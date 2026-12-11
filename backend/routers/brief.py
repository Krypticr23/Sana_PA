"""
Brief router — SANA's morning brief.

Mounted by main.py at prefix "/brief". GET /brief/ gathers today's calendar
events plus due-today and overdue reminders, then asks the model for a short,
friendly summary. The app's daily notification opens this.

Everything is read-only. On the Jetson (no EventKit) the calendar/reminders
sections come back empty with available=false, so the brief still works.
"""

import json
import traceback
from datetime import datetime, time

from fastapi import APIRouter, HTTPException

from routers.chat import agent
from routers.calendar import get_calendar
from routers.tasks import get_reminders

router = APIRouter()

# Overdue = open reminders due any time before today. EventKit needs a start.
_OVERDUE_FROM = datetime(2000, 1, 1)

BRIEF_PROMPT = """You are SANA writing the user's morning brief.
You get today's calendar events and reminders as JSON. Write 3-5 short sentences:
greet them in a way that fits the current time (the "now" field), walk through the day in time order, call out overdue tasks, and end
with one practical suggestion (e.g. a free slot to tackle a task). Use only the
events and tasks in the JSON. Never invent any. If the day is empty, say so warmly.
Plain text, no markdown, no lists."""


def _section(fetch):
    """Run a fetch; return (items, available). 503/403 from the routers -> unavailable."""
    try:
        return fetch(), True
    except HTTPException:
        return [], False


@router.get("/")
async def morning_brief(user_id: str = "krishna", summary: bool = True):
    now = datetime.now()
    day_start = datetime.combine(now.date(), time.min)
    day_end = datetime.combine(now.date(), time.max)

    events, calendar_ok = _section(lambda: get_calendar().get_events(day_start, day_end))
    due, reminders_ok = _section(lambda: get_reminders().get_due(_OVERDUE_FROM, day_end))
    today = now.date().isoformat()
    due_today = [t for t in due if t["due"] and t["due"][:10] == today]
    overdue = [t for t in due if t["due"] and t["due"][:10] < today]

    brief = {
        "date": today,
        "weekday": now.strftime("%A"),
        "events": events,
        "tasks_due_today": due_today,
        "tasks_overdue": overdue,
        "available": {"calendar": calendar_ok, "reminders": reminders_ok},
        "summary": None,
    }
    if not summary:
        return brief

    facts = [f["fact"] for f in agent.memory.get_facts(user_id)]
    context = {k: brief[k] for k in ("date", "weekday", "events", "tasks_due_today", "tasks_overdue")}
    context["now"] = now.strftime("%H:%M")
    context["about_user"] = facts
    try:
        brief["summary"] = (await agent.generate(BRIEF_PROMPT, json.dumps(context))).strip()
    except Exception as exc:
        traceback.print_exc()
        brief["summary_error"] = str(exc)
    return brief
