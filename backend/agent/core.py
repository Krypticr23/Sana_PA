import os
import json
import asyncio
import time
from datetime import datetime, timedelta
from typing import AsyncIterator, Optional

import httpx

from agent.memory import MemoryManager
from agent.memory_tools import MemoryToolkit, MEMORY_TOOLS, MEMORY_TOOL_NAMES

# Calendar tools are optional: only meaningfully available on the Mac (EventKit).
# Importing apple_calendar is always safe — it guards the EventKit import — so
# this never breaks the Jetson.
try:
    from calendar_tools import CalendarToolkit, CALENDAR_TOOLS
    from reminder_tools import ReminderToolkit, REMINDER_TOOLS
    from apple_calendar import _EVENTKIT_AVAILABLE
except Exception:  # pragma: no cover - defensive
    CalendarToolkit = None
    CALENDAR_TOOLS = []
    ReminderToolkit = None
    REMINDER_TOOLS = []
    _EVENTKIT_AVAILABLE = False

_REMINDER_TOOL_NAMES = {t["function"]["name"] for t in REMINDER_TOOLS}

# Configurable so the Mac can run a tool-capable model (e.g. Qwen) while the
# Jetson stays on llama3.2:1b. Matches the SANA_MODEL convention.
OLLAMA_URL = os.environ.get("SANA_OLLAMA_URL", "http://localhost:11434/api/chat")
MODEL = os.environ.get("SANA_MODEL", "llama3.2:1b")

# Qwen 3.5 / Qwen 3 "think" before answering by default, which is slow on a
# laptop. SANA_THINK=false turns that off (run_mac.sh does this); unset leaves
# Ollama's default, which is what older models like llama3.2 need.
_THINK = os.environ.get("SANA_THINK")

# Max round-trips where the model calls tools before we force a text answer.
MAX_TOOL_ITERS = 5

# Generous: the first request after start has to load a ~20 GB model.
OLLAMA_TIMEOUT = float(os.environ.get("SANA_OLLAMA_TIMEOUT", "300"))


def _calendar_tools_enabled() -> bool:
    """Single source of truth for whether calendar tools are active."""
    flag = os.environ.get("SANA_ENABLE_CALENDAR_TOOLS")
    if flag is not None:
        return flag.lower() in ("1", "true", "yes", "on")
    return bool(_EVENTKIT_AVAILABLE and CalendarToolkit)


def _reminder_tools_enabled() -> bool:
    """Same rule as the calendar, with its own SANA_ENABLE_REMINDER_TOOLS flag."""
    flag = os.environ.get("SANA_ENABLE_REMINDER_TOOLS")
    if flag is not None:
        return flag.lower() in ("1", "true", "yes", "on")
    return bool(_EVENTKIT_AVAILABLE and ReminderToolkit)


def _memory_tools_enabled() -> bool:
    """Memory tools need a tool-capable model, so they default on with the
    EventKit tools (the Mac) and off on the Jetson's 1b model."""
    flag = os.environ.get("SANA_ENABLE_MEMORY_TOOLS")
    if flag is not None:
        return flag.lower() in ("1", "true", "yes", "on")
    return _calendar_tools_enabled() or _reminder_tools_enabled()


# How long Ollama keeps the model in memory after a request. Its default (5m)
# means a ~20 s reload after any pause; "-1" keeps it loaded until Ollama quits.
_KEEP_ALIVE = os.environ.get("SANA_KEEP_ALIVE", "2h")


def _ollama_options(payload: dict, think: Optional[bool] = None) -> dict:
    """keep_alive plus thinking: a per-request `think` wins over SANA_THINK."""
    payload["keep_alive"] = _KEEP_ALIVE
    if think is not None:
        payload["think"] = think
    elif _THINK is not None:
        payload["think"] = _THINK.lower() in ("1", "true", "yes", "on")
    return payload


# What the app shows while a tool runs ("Checking your reminders…").
TOOL_STATUS = {
    "list_calendars": "Looking at your calendars",
    "get_events": "Checking your calendar",
    "get_upcoming": "Checking your calendar",
    "create_event": "Preparing the event",
    "update_event": "Preparing the change",
    "delete_event": "Preparing the change",
    "list_reminder_lists": "Looking at your lists",
    "get_reminders": "Checking your reminders",
    "get_due_reminders": "Checking what's due",
    "create_reminder": "Preparing the reminder",
    "update_reminder": "Preparing the change",
    "complete_reminder": "Preparing the change",
    "delete_reminder": "Preparing the change",
    "remember_fact": "Saving to memory",
    "forget_fact": "Updating memory",
}


class ModelNotAvailable(RuntimeError):
    """Ollama is up but doesn't have MODEL (not pulled yet, or still downloading)."""


def _raise_for_ollama(response: httpx.Response) -> None:
    if response.status_code == 404:
        raise ModelNotAvailable(
            f"The model '{MODEL}' isn't available in Ollama yet. If it's still "
            f"downloading, try again when it finishes; otherwise run: ollama pull {MODEL}"
        )
    response.raise_for_status()


def agent_status() -> dict:
    """Config snapshot for the /health/tools diagnostic endpoint."""
    return {
        "model": MODEL,
        "ollama_url": OLLAMA_URL,
        "eventkit_available": _EVENTKIT_AVAILABLE,
        "calendar_tools_enabled": _calendar_tools_enabled(),
        "reminder_tools_enabled": _reminder_tools_enabled(),
        "memory_tools_enabled": _memory_tools_enabled(),
        "think": _THINK,
        "tool_names": [t["function"]["name"] for t in CALENDAR_TOOLS + REMINDER_TOOLS + MEMORY_TOOLS],
    }


SYSTEM_PROMPT = """You are SANA, a personal AI assistant running privately on a local server.
You help the user with:
- Scheduling and calendar management
- Task and appointment planning
- General questions and planning
- Reminders and follow-ups

You are concise, efficient, and proactive. When the user mentions dates, times, or tasks,
you identify them and offer to add them to their calendar or task list.

IMPORTANT: You do NOT have live calendar or to-do list access unless calendar or
reminder tools are provided to you in this request. If you are asked about specific
calendar events or tasks and you have no tools for them, say plainly that you can't
read them on this server and suggest switching to the Mac server. Never invent
events or tasks.

Always respond in a helpful, natural tone.
"""

# Appended when memory tools are active.
MEMORY_ADDENDUM = """

You have a long-term memory of the user. When they tell you something lasting
about themselves (preferences, people in their life, routines, goals), save it
with remember_fact and say briefly that you'll remember it. If they ask you to
forget something, or a saved fact is out of date, use forget_fact with its id.
Never save passwords, codes, or other secrets.
"""

# Appended only when reminder tools are active (i.e. running on the Mac).
REMINDERS_ADDENDUM = """

You also have live access to the user's Apple Reminders (their to-do list) through
tools. Use reminders for tasks and to-dos ("remind me to...", "add X to my list",
"what do I need to do"), and calendar events for things that happen at a time
with a duration (meetings, appointments).

Rules for reminder tools:
- ALWAYS call get_reminders or get_due_reminders before answering what is on the
  to-do list. Only state reminders a tool actually returned. NEVER invent tasks.
- Use the DATE REFERENCE dates for due dates. Use a date only ("2026-06-12") unless
  the user gives a time; with a time ("2026-06-12T14:30") the phone will notify.
- Creating, changing, completing, or deleting a reminder is confirm-first, exactly
  like the calendar: preview without confirm, show the user, then confirm=true.
"""

# Appended when any EventKit tools are active (i.e. running on the Mac).
TOOLS_ADDENDUM = """

You have live access to the user's Apple data through tools.
Today is {today} ({weekday}). The current time is given at the start of the
user's latest message.

DATE REFERENCE — use these EXACT dates. Do NOT calculate dates yourself:
{date_ref}
When the user says a relative day like "tomorrow", "Monday", or "next Friday",
copy the matching date from the list above. Always send times as ISO-8601 local,
e.g. 2026-06-12T14:30.

Rules for calendar tools (if provided):
- To read the schedule, use get_upcoming or get_events. ALWAYS call a tool before
  answering any question about what's scheduled or when the user is free.
- CRITICAL: Only state events that a tool actually returned. If you have not called
  a calendar tool, or it returned zero events, say the calendar is empty for that
  period. NEVER invent events, dates, times, titles, or locations. If a tool
  returns an error, tell the user what went wrong instead of guessing.
- Creating, updating, or deleting an event is a two-step, confirm-first action.
  First call the tool WITHOUT confirm to get a preview, show the user exactly
  what will change, and only after they agree call the same tool again with
  "confirm": true. Never write to the calendar without explicit user agreement.
"""


class AgentCore:
    def __init__(self):
        self.memory = MemoryManager()
        # Enable tools when EventKit is present, unless explicitly disabled.
        self._calendar_enabled = _calendar_tools_enabled()
        self._reminders_enabled = _reminder_tools_enabled()
        self._tools_enabled = self._calendar_enabled or self._reminders_enabled
        self.toolkit = CalendarToolkit() if self._calendar_enabled else None
        self.reminder_toolkit = ReminderToolkit() if self._reminders_enabled else None
        self._memory_enabled = _memory_tools_enabled()
        self.memory_toolkit = MemoryToolkit(self.memory)
        self._tools = (
            (CALENDAR_TOOLS if self._calendar_enabled else [])
            + (REMINDER_TOOLS if self._reminders_enabled else [])
            + (MEMORY_TOOLS if self._memory_enabled else [])
        )
        print(
            f"[SANA] AgentCore ready | model={MODEL} "
            f"| eventkit={_EVENTKIT_AVAILABLE} "
            f"| calendar_tools={'ON' if self._calendar_enabled else 'OFF'} "
            f"| reminder_tools={'ON' if self._reminders_enabled else 'OFF'} "
            f"| memory_tools={'ON' if self._memory_enabled else 'OFF'}"
        )

    def _dispatch(self, user_id: str, name: str, args) -> dict:
        """Route a tool call to the toolkit that owns it."""
        if name in MEMORY_TOOL_NAMES:
            if not self._memory_enabled:
                return {"status": "error", "message": "Memory tools are disabled on this server."}
            return self.memory_toolkit.dispatch(user_id, name, args)
        if name in _REMINDER_TOOL_NAMES:
            if self.reminder_toolkit is None:
                return {"status": "error", "message": "Reminder tools are disabled on this server."}
            return self.reminder_toolkit.dispatch(name, args)
        if self.toolkit is None:
            return {"status": "error", "message": "Calendar tools are disabled on this server."}
        return self.toolkit.dispatch(name, args)

    def _facts_section(self, user_id: str) -> str:
        facts = self.memory.get_facts(user_id)
        if not facts:
            return ""
        lines = "\n".join(f"- {f['fact']}  (id: {f['id']})" for f in facts)
        return f"\n\nWhat you know about the user (from earlier conversations):\n{lines}\n"

    def _system_prompt(self, user_id: str) -> str:
        prompt = SYSTEM_PROMPT
        if self._memory_enabled:
            prompt += MEMORY_ADDENDUM
        prompt += self._facts_section(user_id)
        if not self._tools_enabled:
            return prompt
        now = datetime.now()
        today = now.date()
        ref_lines = []
        for i in range(8):
            d = today + timedelta(days=i)
            tag = "   <- today" if i == 0 else ("   <- tomorrow" if i == 1 else "")
            ref_lines.append(f"  {d.isoformat()} ({d.strftime('%A')}){tag}")
        # Only the date goes in the system prompt (changes once a day), never the
        # time: an unchanged system prompt lets Ollama reuse its cached work on
        # these ~3,400 tokens instead of re-reading them for every message.
        prompt += TOOLS_ADDENDUM.format(
            today=today.isoformat(),
            weekday=now.strftime("%A"),
            date_ref="\n".join(ref_lines),
        )
        if self._reminders_enabled:
            prompt += REMINDERS_ADDENDUM
        return prompt

    async def chat(self, user_id: str, message: str, conversation_id: Optional[str] = None, think: Optional[bool] = None) -> dict:
        """Non-streaming chat: runs chat_stream to completion."""
        result = {}
        async for event in self.chat_stream(user_id, message, conversation_id, think):
            if event["type"] == "done":
                result = {"response": event["response"], "conversation_id": event["conversation_id"]}
        return result

    async def chat_stream(
        self, user_id: str, message: str, conversation_id: Optional[str] = None, think: Optional[bool] = None
    ) -> AsyncIterator[dict]:
        """Run one chat turn, yielding events as the reply is produced:

          {"type": "thinking", "text": ...}  reasoning tokens (think mode only)
          {"type": "delta", "text": ...}     answer tokens
          {"type": "status", "text": ...}    a tool is running
          {"type": "reset"}                  drop the partial answer: that round
                                             turned into tool calls
          {"type": "done", "response", "conversation_id", "thought_seconds"}

        Errors (e.g. ModelNotAvailable) are raised; the router reports them.
        """
        history = self.memory.get_history(user_id, conversation_id)
        messages = [{"role": "system", "content": self._system_prompt(user_id)}]
        messages.extend(history)
        # The clock rides on the newest message (see _system_prompt). Only the
        # model sees this prefix; history stores the user's words as typed.
        stamp = datetime.now().strftime("%H:%M")
        content = f"[{stamp}] {message}" if self._tools_enabled else message
        messages.append({"role": "user", "content": content})

        assistant_message = ""
        thought_seconds = 0.0
        async with httpx.AsyncClient(timeout=OLLAMA_TIMEOUT) as client:
            for _ in range(MAX_TOOL_ITERS):
                payload = _ollama_options({"model": MODEL, "messages": messages, "stream": True}, think)
                if self._tools:
                    payload["tools"] = self._tools

                content, tool_calls = "", []
                think_started = None
                async with client.stream("POST", OLLAMA_URL, json=payload) as response:
                    if response.status_code >= 400:
                        await response.aread()
                        _raise_for_ollama(response)
                    async for line in response.aiter_lines():
                        if not line.strip():
                            continue
                        chunk = json.loads(line)
                        if chunk.get("error"):
                            raise RuntimeError(chunk["error"])
                        msg = chunk.get("message", {}) or {}
                        if msg.get("thinking"):
                            think_started = think_started or time.monotonic()
                            yield {"type": "thinking", "text": msg["thinking"]}
                        if (msg.get("content") or msg.get("tool_calls")) and think_started:
                            thought_seconds += time.monotonic() - think_started
                            think_started = None
                        if msg.get("content"):
                            content += msg["content"]
                            yield {"type": "delta", "text": msg["content"]}
                        if msg.get("tool_calls"):
                            tool_calls.extend(msg["tool_calls"])
                        if chunk.get("done"):
                            break
                if think_started:
                    thought_seconds += time.monotonic() - think_started

                if not tool_calls:
                    if self._tools:
                        print("[SANA] model answered with NO tool calls this turn")
                    assistant_message = content
                    break

                names = [(c.get("function", {}) or {}).get("name") for c in tool_calls]
                print(f"[SANA] model requested {len(tool_calls)} tool call(s): {names}")
                if content:
                    yield {"type": "reset"}

                # Record the assistant's tool-call turn, then run each tool.
                messages.append({"role": "assistant", "content": content, "tool_calls": tool_calls})
                for call in tool_calls:
                    fn = call.get("function", {}) or {}
                    name = fn.get("name", "")
                    args = fn.get("arguments", {})
                    yield {"type": "status", "text": TOOL_STATUS.get(name, "Working on it")}
                    # EventKit is blocking — run it off the event loop.
                    result = await asyncio.to_thread(self._dispatch, user_id, name, args)
                    print(f"[SANA]   tool {name} args={args} -> {result.get('status')}")
                    messages.append({"role": "tool", "content": json.dumps(result)})
            else:
                # Loop exhausted without a final text answer.
                assistant_message = (
                    "I started working on that but ran out of tool steps. "
                    "Could you rephrase or break it into smaller parts?"
                )
                yield {"type": "delta", "text": assistant_message}

        conv_id = self.memory.save_message(
            user_id=user_id,
            conversation_id=conversation_id,
            user_message=message,
            assistant_message=assistant_message,
        )
        yield {
            "type": "done",
            "response": assistant_message,
            "conversation_id": conv_id,
            "thought_seconds": round(thought_seconds, 1),
        }

    async def generate(self, system: str, user: str) -> str:
        """One-shot completion with no tools or history (used by the morning brief)."""
        payload = _ollama_options({
            "model": MODEL,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "stream": False,
        })
        async with httpx.AsyncClient(timeout=OLLAMA_TIMEOUT) as client:
            response = await client.post(OLLAMA_URL, json=payload)
            _raise_for_ollama(response)
            return response.json().get("message", {}).get("content", "")
