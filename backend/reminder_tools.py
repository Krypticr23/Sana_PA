"""
reminder_tools.py — SANA agent tool layer for Apple Reminders (tasks).

Same shape as calendar_tools.py:

  1. REMINDER_TOOLS  — JSON tool schemas handed to Ollama via `tools=`.
  2. ReminderToolkit — dispatcher: tool name + arguments -> AppleReminders call
     -> JSON-serializable result.

WRITE SAFETY
------------
create_reminder / update_reminder / complete_reminder / delete_reminder do NOT
execute unless the model passes "confirm": true. Without it the toolkit returns
a {"status": "confirmation_required", ...} preview, exactly like the calendar.
"""

from __future__ import annotations

from typing import Any, Optional

from apple_calendar import CalendarError
from apple_reminders import AppleReminders
from calendar_tools import CalendarToolkit


# ---------------------------------------------------------------------------
# Tool schemas (Ollama / OpenAI function-calling format)
# ---------------------------------------------------------------------------
REMINDER_TOOLS: list[dict] = [
    {
        "type": "function",
        "function": {
            "name": "list_reminder_lists",
            "description": (
                "List the user's Apple Reminders lists (name, id, writable, and "
                "which is the default). Call this if you need a list_id."
            ),
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_reminders",
            "description": (
                "Get the user's tasks / to-dos from Apple Reminders. Returns open "
                "reminders unless include_completed is true. Use this to answer "
                "'what's on my to-do list' or to find a reminder id."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "list_id": {"type": "string", "description": "Only this list. Omit for all lists."},
                    "include_completed": {"type": "boolean", "description": "Also return ticked-off reminders. Default false."},
                },
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_due_reminders",
            "description": (
                "Get open reminders that are due inside a time window, e.g. "
                "'what do I need to do today'. Reminders with no due date are not included."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "start": {"type": "string", "description": "Window start, ISO-8601 local, e.g. '2026-06-12T00:00'."},
                    "end": {"type": "string", "description": "Window end, ISO-8601 local, e.g. '2026-06-12T23:59'."},
                },
                "required": ["start", "end"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_reminder",
            "description": (
                "Create a task in Apple Reminders. WRITE ACTION: must be called "
                "with confirm=true to actually write. Call once without confirm to "
                "get a preview, show it to the user, then again with confirm=true."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string", "description": "What needs doing."},
                    "due": {
                        "type": "string",
                        "description": (
                            "Optional due date. '2026-06-12' for a date only, or "
                            "'2026-06-12T14:30' to also get a notification at that time."
                        ),
                    },
                    "list_id": {"type": "string", "description": "Target list id. Omit for the default list."},
                    "notes": {"type": "string", "description": "Optional notes."},
                    "priority": {"type": "string", "enum": ["none", "low", "medium", "high"]},
                    "confirm": {"type": "boolean", "description": "Set true to actually create. Omit/false returns a preview."},
                },
                "required": ["title"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_reminder",
            "description": (
                "Change a reminder by id (rename, reschedule, move list). WRITE "
                "ACTION: must be called with confirm=true. Only passed fields "
                "change; due='' removes the due date. Get the id via get_reminders."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "reminder_id": {"type": "string", "description": "Identifier of the reminder to change."},
                    "title": {"type": "string"},
                    "due": {"type": "string", "description": "New due date/time, or '' to clear it."},
                    "notes": {"type": "string"},
                    "priority": {"type": "string", "enum": ["none", "low", "medium", "high"]},
                    "list_id": {"type": "string", "description": "Move to this list."},
                    "confirm": {"type": "boolean", "description": "Set true to actually update. Omit/false returns a preview."},
                },
                "required": ["reminder_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "complete_reminder",
            "description": (
                "Mark a reminder as done (or re-open it with completed=false). "
                "WRITE ACTION: must be called with confirm=true."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "reminder_id": {"type": "string", "description": "Identifier of the reminder."},
                    "completed": {"type": "boolean", "description": "Default true. false re-opens it."},
                    "confirm": {"type": "boolean", "description": "Set true to actually change it. Omit/false returns a preview."},
                },
                "required": ["reminder_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "delete_reminder",
            "description": (
                "Delete a reminder by id. WRITE ACTION: must be called with "
                "confirm=true. Prefer complete_reminder when the user just finished it."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "reminder_id": {"type": "string", "description": "Identifier of the reminder to delete."},
                    "confirm": {"type": "boolean", "description": "Set true to actually delete. Omit/false returns a preview."},
                },
                "required": ["reminder_id"],
            },
        },
    },
]

# Names that mutate Reminders and therefore require confirm=true.
_WRITE_TOOLS = {
    "create_reminder": "create",
    "update_reminder": "update",
    "complete_reminder": "complete",
    "delete_reminder": "delete",
}


class ReminderToolkit:
    """Dispatches model tool calls to a single AppleReminders instance."""

    def __init__(self, reminders: Optional[AppleReminders] = None, allow_writes: bool = True):
        # Lazy: don't trigger the macOS permission prompt until first use.
        self._reminders = reminders
        self._allow_writes = allow_writes

    @property
    def reminders(self) -> AppleReminders:
        if self._reminders is None:
            self._reminders = AppleReminders(allow_writes=self._allow_writes)
        return self._reminders

    # -- main entry ---------------------------------------------------------
    def dispatch(self, name: str, arguments: Any) -> dict:
        """Run a tool call. Always returns a JSON-serializable dict (never raises)."""
        try:
            args = CalendarToolkit._coerce_args(arguments)
        except (ValueError, CalendarError) as exc:
            return {"status": "error", "message": f"Bad arguments: {exc}"}

        # Write-safety gate: require an explicit confirm flag.
        if name in _WRITE_TOOLS and not bool(args.get("confirm")):
            return self._preview(name, args)

        try:
            handler = getattr(self, f"_do_{name}", None)
            if handler is None:
                return {"status": "error", "message": f"Unknown tool: {name}"}
            return handler(args)
        except CalendarError as exc:  # includes RemindersError and date-parse errors
            return {"status": "error", "message": str(exc)}
        except Exception as exc:  # defensive: keep the agent loop alive
            return {"status": "error", "message": f"Unexpected error: {exc}"}

    # -- previews (returned when confirm is missing/false) ------------------
    @staticmethod
    def _preview(name: str, args: dict) -> dict:
        proposed = {k: v for k, v in args.items() if k != "confirm"}
        verb = _WRITE_TOOLS[name]
        return {
            "status": "confirmation_required",
            "action": verb,
            "proposed": proposed,
            "message": (
                f"This will {verb} a reminder. Confirm the details with the "
                f"user, then call {name} again with confirm=true."
            ),
        }

    # -- read handlers ------------------------------------------------------
    def _do_list_reminder_lists(self, args: dict) -> dict:
        return {"status": "ok", "lists": self.reminders.list_lists()}

    def _do_get_reminders(self, args: dict) -> dict:
        list_id = args.get("list_id")
        items = self.reminders.get_reminders(
            list_ids=[list_id] if list_id else None,
            include_completed=bool(args.get("include_completed", False)),
        )
        return {"status": "ok", "count": len(items), "reminders": items}

    def _do_get_due_reminders(self, args: dict) -> dict:
        items = self.reminders.get_due(args["start"], args["end"])
        return {"status": "ok", "count": len(items), "reminders": items}

    # -- write handlers (only reached when confirm=true) --------------------
    def _do_create_reminder(self, args: dict) -> dict:
        reminder = self.reminders.create_reminder(
            title=args["title"],
            due=args.get("due"),
            list_id=args.get("list_id"),
            notes=args.get("notes"),
            priority=args.get("priority") or "none",
        )
        return {"status": "created", "reminder": reminder}

    def _do_update_reminder(self, args: dict) -> dict:
        reminder = self.reminders.update_reminder(
            reminder_id=args["reminder_id"],
            title=args.get("title"),
            due=args.get("due"),
            notes=args.get("notes"),
            priority=args.get("priority"),
            list_id=args.get("list_id"),
        )
        return {"status": "updated", "reminder": reminder}

    def _do_complete_reminder(self, args: dict) -> dict:
        reminder = self.reminders.complete_reminder(
            args["reminder_id"], completed=bool(args.get("completed", True))
        )
        return {"status": "completed" if reminder["completed"] else "reopened", "reminder": reminder}

    def _do_delete_reminder(self, args: dict) -> dict:
        self.reminders.delete_reminder(args["reminder_id"])
        return {"status": "deleted", "reminder_id": args["reminder_id"]}
