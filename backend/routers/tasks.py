"""
Tasks router — Apple Reminders (native EventKit) for SANA.

Mounted by main.py at prefix "/tasks". Mirrors routers/calendar.py: real work
only happens on the Mac; on the Jetson every endpoint returns HTTP 503 with a
clear message so the rest of the backend keeps working.
"""

from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from apple_calendar import _EVENTKIT_AVAILABLE, CalendarAccessDenied, CalendarError
from apple_reminders import AppleReminders

router = APIRouter()

# Lazily-created singleton so the macOS permission prompt only fires on first use.
_reminders: Optional[AppleReminders] = None


def get_reminders() -> AppleReminders:
    if not _EVENTKIT_AVAILABLE:
        raise HTTPException(
            status_code=503,
            detail=(
                "Apple Reminders is only available on the Mac server (EventKit "
                "is macOS-only). Switch SANA to the Mac server to use tasks."
            ),
        )
    global _reminders
    if _reminders is None:
        try:
            _reminders = AppleReminders(allow_writes=True)
        except CalendarAccessDenied as exc:
            raise HTTPException(status_code=403, detail=str(exc))
        except CalendarError as exc:
            raise HTTPException(status_code=500, detail=str(exc))
    return _reminders


# --------------------------------------------------------------------------
# Request models
# --------------------------------------------------------------------------
class CreateTaskBody(BaseModel):
    title: str
    due: Optional[str] = None
    list_id: Optional[str] = None
    notes: Optional[str] = None
    priority: str = "none"


class UpdateTaskBody(BaseModel):
    title: Optional[str] = None
    due: Optional[str] = None  # "" clears the due date
    notes: Optional[str] = None
    priority: Optional[str] = None
    list_id: Optional[str] = None


class CompleteTaskBody(BaseModel):
    completed: bool = True


def _guard(fn):
    """Run an engine call, mapping CalendarError/RemindersError -> HTTP errors."""
    try:
        return fn()
    except HTTPException:
        raise
    except CalendarAccessDenied as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except CalendarError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# --------------------------------------------------------------------------
# Routes (plain `def` so blocking EventKit calls run in FastAPI's threadpool)
# --------------------------------------------------------------------------
@router.get("/")
def get_tasks(
    list_id: Optional[str] = Query(None, description="Only this list"),
    include_completed: bool = False,
):
    rem = get_reminders()
    items = _guard(
        lambda: rem.get_reminders(
            list_ids=[list_id] if list_id else None,
            include_completed=include_completed,
        )
    )
    return {"count": len(items), "tasks": items}


@router.get("/lists")
def list_lists():
    rem = get_reminders()
    return {"lists": _guard(rem.list_lists)}


@router.get("/due")
def get_due(
    start: str = Query(..., description="ISO-8601 local, e.g. 2026-06-12T00:00"),
    end: str = Query(..., description="ISO-8601 local, e.g. 2026-06-12T23:59"),
):
    rem = get_reminders()
    items = _guard(lambda: rem.get_due(start, end))
    return {"count": len(items), "tasks": items}


@router.get("/{task_id}")
def get_task(task_id: str):
    rem = get_reminders()
    task = _guard(lambda: rem.get_reminder(task_id))
    if task is None:
        raise HTTPException(status_code=404, detail=f"No task with id {task_id}")
    return task


@router.post("/", status_code=201)
def create_task(body: CreateTaskBody):
    rem = get_reminders()
    task = _guard(
        lambda: rem.create_reminder(
            title=body.title,
            due=body.due,
            list_id=body.list_id,
            notes=body.notes,
            priority=body.priority,
        )
    )
    return {"status": "created", "task": task}


@router.patch("/{task_id}")
def update_task(task_id: str, body: UpdateTaskBody):
    rem = get_reminders()
    task = _guard(
        lambda: rem.update_reminder(
            reminder_id=task_id,
            title=body.title,
            due=body.due,
            notes=body.notes,
            priority=body.priority,
            list_id=body.list_id,
        )
    )
    return {"status": "updated", "task": task}


@router.post("/{task_id}/complete")
def complete_task(task_id: str, body: CompleteTaskBody = CompleteTaskBody()):
    rem = get_reminders()
    task = _guard(lambda: rem.complete_reminder(task_id, completed=body.completed))
    return {"status": "completed" if task["completed"] else "reopened", "task": task}


@router.delete("/{task_id}")
def delete_task(task_id: str):
    rem = get_reminders()
    _guard(lambda: rem.delete_reminder(task_id))
    return {"status": "deleted", "task_id": task_id}
