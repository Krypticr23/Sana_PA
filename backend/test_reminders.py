#!/usr/bin/env python3
"""
test_reminders.py — run this ON THE MAC to verify the Apple Reminders integration.

Examples:
    python test_reminders.py access            # request/confirm permission
    python test_reminders.py lists             # list your Reminders lists
    python test_reminders.py open              # open (not done) reminders
    python test_reminders.py roundtrip         # create a temp reminder, tick it, delete it

The 'roundtrip' command is the real end-to-end test: it writes a clearly-labeled
test reminder due ~1 hour from now, reads it back, edits it, completes it, then
deletes it. Safe to run.
"""

import argparse
import sys
from datetime import datetime, timedelta

from apple_calendar import CalendarError
from apple_reminders import AppleReminders


def cmd_access(_args):
    AppleReminders()  # __init__ requests access; raises if denied
    print("Reminders access granted.")


def cmd_lists(_args):
    rem = AppleReminders()
    for l in rem.list_lists():
        flag = " (default)" if l["is_default"] else ""
        rw = "rw" if l["allows_modifications"] else "ro"
        print(f"[{rw}] {l['title']}{flag}")
        print(f"      id={l['id']}  source={l['source']}")


def cmd_open(_args):
    rem = AppleReminders()
    items = rem.get_reminders()
    if not items:
        print("No open reminders.")
        return
    for r in items:
        print(f"{r['due'] or '(no date)':20}  {r['title']}  ({r['list']}, priority {r['priority']})")
        print(f"      id={r['id']}")


def cmd_roundtrip(_args):
    rem = AppleReminders(allow_writes=True)
    due = (datetime.now() + timedelta(hours=1)).replace(second=0, microsecond=0)
    print("Creating a temporary test reminder...")
    r = rem.create_reminder(
        title="SANA test reminder (safe to delete)",
        due=due.isoformat(timespec="minutes"),
        notes="Created by test_reminders.py roundtrip. Will be deleted automatically.",
        priority="low",
    )
    print(f"  created: {r['title']} due {r['due']}  (list: {r['list']})")
    print(f"  id: {r['id']}")

    fetched = rem.get_reminder(r["id"])
    print(f"  read back OK: {fetched is not None and fetched['title'] == r['title']}")

    in_window = rem.get_due(due - timedelta(minutes=5), due + timedelta(minutes=5))
    print(f"  found by due-window query: {any(x['id'] == r['id'] for x in in_window)}")

    r = rem.update_reminder(r["id"], due=due.date().isoformat(), priority="high")
    print(f"  updated OK: {r['due'] == due.date().isoformat() and r['priority'] == 'high'}")

    r = rem.complete_reminder(r["id"])
    print(f"  completed OK: {r['completed']}")

    print("Deleting the test reminder...")
    rem.delete_reminder(r["id"])
    gone = rem.get_reminder(r["id"]) is None
    print(f"  deleted OK: {gone}")
    print("\nRoundtrip complete — read + write are working.")


def main():
    parser = argparse.ArgumentParser(description="SANA Apple Reminders test CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("access", help="Request / confirm Reminders permission")
    sub.add_parser("lists", help="List Reminders lists")
    sub.add_parser("open", help="Open (not completed) reminders")
    sub.add_parser("roundtrip", help="Create + read + edit + complete + delete a temp reminder")

    args = parser.parse_args()
    handlers = {
        "access": cmd_access,
        "lists": cmd_lists,
        "open": cmd_open,
        "roundtrip": cmd_roundtrip,
    }
    try:
        handlers[args.command](args)
    except CalendarError as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
