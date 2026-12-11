"""
apple_reminders.py — SANA's native Apple Reminders engine (macOS / EventKit).

Sister module to apple_calendar.py. Reminders live in the same EventKit store
as calendar events, so the same rules apply: no app-specific password, no stored
secret, no direct iCloud round-trip. SANA reads/writes the local Reminders store
the Mac keeps in sync with iCloud, so tasks show up on the iPhone too.

Constraints (same as the calendar):
  * Only works on macOS.
  * Only works while the Mac is on.
  * Requires a one-time Reminders permission grant (System Settings ->
    Privacy & Security -> Reminders). This is SEPARATE from the Calendar grant.

Due dates are LOCAL time. Pass "2026-06-12" for a date-only reminder or
"2026-06-12T14:30" for a timed one. Timed reminders also get an alarm so the
phone actually notifies at that time.

Public API (see AppleReminders):
    rem = AppleReminders()             # creates store, requests access
    rem.list_lists()
    rem.get_reminders(list_id=None, include_completed=False)
    rem.get_due(start, end)
    rem.create_reminder(title, due=None, ...)
    rem.update_reminder(reminder_id, ...)
    rem.complete_reminder(reminder_id, completed=True)
    rem.delete_reminder(reminder_id)
"""

from __future__ import annotations

import sys
import threading
from datetime import datetime
from typing import Iterable, Optional, Union

from apple_calendar import (
    CalendarAccessDenied,
    CalendarError,
    _EVENTKIT_AVAILABLE,
    _require_eventkit,
    _to_nsdate,
    _from_nsdate,
)

if _EVENTKIT_AVAILABLE:  # pragma: no branch - depends on platform
    from EventKit import (  # type: ignore
        EKAlarm,
        EKEntityTypeReminder,
        EKEventStore,
        EKReminder,
    )
    from Foundation import (  # type: ignore
        NSCalendar,
        NSCalendarUnitDay,
        NSCalendarUnitHour,
        NSCalendarUnitMinute,
        NSCalendarUnitMonth,
        NSCalendarUnitYear,
    )


DateLike = Union[datetime, str]

# EventKit priority scale: 0 = none, 1 = high, 5 = medium, 9 = low.
_PRIORITY_TO_EK = {"none": 0, "high": 1, "medium": 5, "low": 9}


def _priority_name(value: int) -> str:
    if value == 0:
        return "none"
    if value <= 4:
        return "high"
    if value == 5:
        return "medium"
    return "low"


class RemindersError(CalendarError):
    """Raised for any Reminders / permission / write-guard problem.

    Subclasses CalendarError so callers that already handle calendar errors
    (the tool dispatcher, the routers) handle these the same way.
    """


class RemindersAccessDenied(RemindersError, CalendarAccessDenied):
    """Raised when the user has not granted Reminders permission."""


def _is_date_only(value: DateLike) -> bool:
    """True for "2026-06-12" (no time part) — those become all-day reminders."""
    return isinstance(value, str) and "T" not in value.strip() and " " not in value.strip()


def _due_components(value: DateLike):
    """Python datetime/str -> NSDateComponents for EKReminder.dueDateComponents."""
    units = NSCalendarUnitYear | NSCalendarUnitMonth | NSCalendarUnitDay
    if not _is_date_only(value):
        units |= NSCalendarUnitHour | NSCalendarUnitMinute
    return NSCalendar.currentCalendar().components_fromDate_(units, _to_nsdate(value))


def _due_to_iso(components) -> Optional[str]:
    """NSDateComponents -> "2026-06-12" (date-only) or "2026-06-12T14:30:00"."""
    if components is None:
        return None
    nsdate = NSCalendar.currentCalendar().dateFromComponents_(components)
    dt = _from_nsdate(nsdate)
    if dt is None:
        return None
    # NSDateComponentUndefined is a huge sentinel when the hour wasn't set.
    if not (0 <= components.hour() <= 23):
        return dt.date().isoformat()
    return dt.isoformat()


class AppleReminders:
    """Native Apple Reminders access for SANA.

    Parameters mirror AppleCalendar: allow_writes is the master safety switch,
    request_timeout bounds the permission dialog / fetch callbacks.
    """

    def __init__(
        self,
        allow_writes: bool = True,
        request_timeout: float = 60.0,
        auto_request: bool = True,
    ) -> None:
        _require_eventkit()
        self.allow_writes = allow_writes
        self.request_timeout = request_timeout
        self._store = EKEventStore.alloc().init()
        self._access_granted = False
        if auto_request:
            self.request_access()

    # ------------------------------------------------------------------ access
    def request_access(self) -> bool:
        """Request Reminders access. Blocks until the user responds or timeout."""
        result = {"granted": False, "error": None}
        done = threading.Event()

        def _handler(granted, error):  # called on a background queue by EventKit
            result["granted"] = bool(granted)
            result["error"] = error
            done.set()

        store = self._store
        if hasattr(store, "requestFullAccessToRemindersWithCompletion_"):
            # macOS 14 (Sonoma) and later.
            store.requestFullAccessToRemindersWithCompletion_(_handler)
        elif hasattr(store, "requestAccessToEntityType_completion_"):
            store.requestAccessToEntityType_completion_(EKEntityTypeReminder, _handler)
        else:  # pragma: no cover
            raise RemindersError("No known EventKit access-request selector found.")

        if not done.wait(timeout=self.request_timeout):
            raise RemindersError(
                "Timed out waiting for Reminders permission. If no dialog "
                "appeared, grant access manually in System Settings -> "
                "Privacy & Security -> Reminders."
            )

        self._access_granted = result["granted"]
        if not self._access_granted:
            err = result["error"]
            raise RemindersAccessDenied(
                "Reminders access was denied. Enable it under System Settings "
                "-> Privacy & Security -> Reminders for the app running SANA "
                f"(Terminal / Python). {('Detail: ' + str(err)) if err else ''}"
            )
        return True

    def _ensure_access(self) -> None:
        if not self._access_granted:
            self.request_access()

    # ------------------------------------------------------------------- lists
    def list_lists(self) -> list[dict]:
        """Return all reminder lists (EventKit calls them calendars)."""
        self._ensure_access()
        default = self._store.defaultCalendarForNewReminders()
        default_id = str(default.calendarIdentifier()) if default is not None else None
        out = []
        for lst in self._store.calendarsForEntityType_(EKEntityTypeReminder):
            lid = str(lst.calendarIdentifier())
            out.append(
                {
                    "id": lid,
                    "title": str(lst.title()),
                    "source": str(lst.source().title()) if lst.source() else None,
                    "allows_modifications": bool(lst.allowsContentModifications()),
                    "is_default": lid == default_id,
                }
            )
        return out

    def _list_by_id(self, list_id: Optional[str]):
        """Resolve a list id to an EKCalendar, or the default list if None."""
        if list_id is None:
            lst = self._store.defaultCalendarForNewReminders()
            if lst is None:
                raise RemindersError(
                    "No default Reminders list. Pass list_id explicitly "
                    "(see list_lists())."
                )
            return lst
        lst = self._store.calendarWithIdentifier_(list_id)
        if lst is None:
            raise RemindersError(f"No reminder list with id {list_id!r}.")
        return lst

    def _reminder_by_id(self, reminder_id: str):
        item = self._store.calendarItemWithIdentifier_(reminder_id)
        if item is None or not isinstance(item, EKReminder):
            raise RemindersError(f"No reminder with id {reminder_id!r}.")
        return item

    # ------------------------------------------------------------------- reads
    def _fetch(self, predicate) -> list[dict]:
        """Run an async EventKit reminder fetch and wait for the result."""
        result = {"items": None}
        done = threading.Event()

        def _handler(reminders):  # called on a background queue by EventKit
            result["items"] = list(reminders or [])
            done.set()

        self._store.fetchRemindersMatchingPredicate_completion_(predicate, _handler)
        if not done.wait(timeout=self.request_timeout):
            raise RemindersError("Timed out fetching reminders from EventKit.")

        items = [self._reminder_to_dict(r) for r in result["items"]]
        # Undated reminders sort last, then by title.
        items.sort(key=lambda r: (r["due"] is None, r["due"] or "", r["title"]))
        return items

    def get_reminders(
        self,
        list_ids: Optional[Iterable[str]] = None,
        include_completed: bool = False,
    ) -> list[dict]:
        """Return reminders, open ones only unless include_completed is True.

        list_ids: restrict to specific lists; None = all lists.
        """
        self._ensure_access()
        lists = None
        if list_ids is not None:
            lists = [self._list_by_id(lid) for lid in list_ids]

        if include_completed:
            predicate = self._store.predicateForRemindersInCalendars_(lists)
        else:
            predicate = self._store.predicateForIncompleteRemindersWithDueDateStarting_ending_calendars_(
                None, None, lists
            )
        return self._fetch(predicate)

    def get_due(self, start: DateLike, end: DateLike) -> list[dict]:
        """Open reminders due between start and end (e.g. 'what's due today')."""
        self._ensure_access()
        predicate = self._store.predicateForIncompleteRemindersWithDueDateStarting_ending_calendars_(
            _to_nsdate(start), _to_nsdate(end), None
        )
        return self._fetch(predicate)

    def get_reminder(self, reminder_id: str) -> Optional[dict]:
        """Fetch a single reminder by its identifier (or None)."""
        self._ensure_access()
        try:
            return self._reminder_to_dict(self._reminder_by_id(reminder_id))
        except RemindersError:
            return None

    # ------------------------------------------------------------------ writes
    def _guard_writes(self) -> None:
        if not self.allow_writes:
            raise RemindersError(
                "Writes are disabled (allow_writes=False). Construct "
                "AppleReminders(allow_writes=True) to change reminders."
            )

    def _set_due(self, rem, due: Optional[DateLike]) -> None:
        """Set (or clear, with "") the due date, keeping one alarm in sync."""
        for alarm in list(rem.alarms() or []):
            rem.removeAlarm_(alarm)
        if not due:
            rem.setDueDateComponents_(None)
            return
        rem.setDueDateComponents_(_due_components(due))
        if not _is_date_only(due):
            rem.addAlarm_(EKAlarm.alarmWithAbsoluteDate_(_to_nsdate(due)))

    def _save(self, rem, verb: str) -> dict:
        ok, err = self._store.saveReminder_commit_error_(rem, True, None)
        if not ok:
            raise RemindersError(f"Failed to {verb} reminder: {err}")
        return self._reminder_to_dict(rem)

    def create_reminder(
        self,
        title: str,
        due: Optional[DateLike] = None,
        list_id: Optional[str] = None,
        notes: Optional[str] = None,
        priority: str = "none",
    ) -> dict:
        """Create a new reminder and return it as a dict."""
        self._guard_writes()
        self._ensure_access()

        lst = self._list_by_id(list_id)
        if not lst.allowsContentModifications():
            raise RemindersError(f"List {lst.title()!r} is read-only; choose a writable one.")
        if priority not in _PRIORITY_TO_EK:
            raise RemindersError(f"priority must be one of {sorted(_PRIORITY_TO_EK)}.")

        rem = EKReminder.reminderWithEventStore_(self._store)
        rem.setTitle_(title)
        rem.setCalendar_(lst)
        rem.setPriority_(_PRIORITY_TO_EK[priority])
        if notes:
            rem.setNotes_(notes)
        if due:
            self._set_due(rem, due)
        return self._save(rem, "create")

    def update_reminder(
        self,
        reminder_id: str,
        title: Optional[str] = None,
        due: Optional[DateLike] = None,
        notes: Optional[str] = None,
        priority: Optional[str] = None,
        list_id: Optional[str] = None,
    ) -> dict:
        """Update fields on a reminder. Only provided fields change.

        Pass due="" to remove the due date.
        """
        self._guard_writes()
        self._ensure_access()
        rem = self._reminder_by_id(reminder_id)

        if title is not None:
            rem.setTitle_(title)
        if due is not None:
            self._set_due(rem, due)
        if notes is not None:
            rem.setNotes_(notes)
        if priority is not None:
            if priority not in _PRIORITY_TO_EK:
                raise RemindersError(f"priority must be one of {sorted(_PRIORITY_TO_EK)}.")
            rem.setPriority_(_PRIORITY_TO_EK[priority])
        if list_id is not None:
            rem.setCalendar_(self._list_by_id(list_id))
        return self._save(rem, "update")

    def complete_reminder(self, reminder_id: str, completed: bool = True) -> dict:
        """Tick a reminder off (or re-open it with completed=False)."""
        self._guard_writes()
        self._ensure_access()
        rem = self._reminder_by_id(reminder_id)
        rem.setCompleted_(bool(completed))
        return self._save(rem, "complete")

    def delete_reminder(self, reminder_id: str) -> bool:
        """Delete a reminder by identifier. Returns True on success."""
        self._guard_writes()
        self._ensure_access()
        rem = self._reminder_by_id(reminder_id)
        ok, err = self._store.removeReminder_commit_error_(rem, True, None)
        if not ok:
            raise RemindersError(f"Failed to delete reminder: {err}")
        return True

    # --------------------------------------------------------------- internals
    @staticmethod
    def _reminder_to_dict(rem) -> dict:
        lst = rem.calendar()
        completed_at = _from_nsdate(rem.completionDate())
        return {
            "id": str(rem.calendarItemIdentifier()),
            "title": str(rem.title()) if rem.title() else "",
            "due": _due_to_iso(rem.dueDateComponents()),
            "completed": bool(rem.isCompleted()),
            "completed_at": completed_at.isoformat() if completed_at else None,
            "priority": _priority_name(int(rem.priority())),
            "notes": str(rem.notes()) if rem.notes() else None,
            "list": str(lst.title()) if lst else None,
            "list_id": str(lst.calendarIdentifier()) if lst else None,
        }


# ---------------------------------------------------------------------------
# Tiny manual check when run directly:  python apple_reminders.py
# ---------------------------------------------------------------------------
if __name__ == "__main__":  # pragma: no cover
    try:
        rem = AppleReminders()
        print("Lists:")
        for l in rem.list_lists():
            flag = " (default)" if l["is_default"] else ""
            rw = "rw" if l["allows_modifications"] else "ro"
            print(f"  [{rw}] {l['title']}{flag}  id={l['id']}")
        print("\nOpen reminders:")
        for r in rem.get_reminders():
            print(f"  {r['due'] or '(no date)':20}  {r['title']}  ({r['list']})")
    except RemindersError as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)
