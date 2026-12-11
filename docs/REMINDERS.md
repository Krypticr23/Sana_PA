# Apple Reminders (Tasks) integration

SANA reads and writes your **Apple Reminders** as its to-do list, through the same
**EventKit** framework as the calendar (see [CALENDAR.md](CALENDAR.md)). Same
rules: Mac server only, no passwords, everything stays on the Mac and syncs to
your iPhone through iCloud as usual.

## Files

```
backend/apple_reminders.py    # EventKit engine (read + write)
backend/reminder_tools.py     # LLM tool schemas + dispatcher (used by the agent)
backend/routers/tasks.py      # REST endpoints at /tasks
backend/test_reminders.py     # CLI to check permission + run a safe roundtrip
```

## One-time permission

Reminders needs its **own** grant, separate from Calendar. `run_mac.sh` asks for
it on start. To do it by hand:

```bash
cd backend && source .venv/bin/activate
python test_reminders.py access      # click OK on the macOS prompt
python test_reminders.py roundtrip   # create -> read -> edit -> complete -> delete
```

If you said no, turn it on under System Settings → Privacy & Security → Reminders.

## What chat can do

Ask things like "what's on my to-do list?", "remind me to call the dentist
tomorrow at 10", or "tick off buy milk". Every change (create, edit, complete,
delete) is **confirm-first**: SANA shows what it will do and waits for your yes.

Due dates: `2026-06-12` makes a date-only reminder; `2026-06-12T10:00` also
sets an alarm, so your phone notifies at that time.

## REST endpoints

| Method | Path | What |
|---|---|---|
| GET | `/tasks/` | Open tasks (`?include_completed=true`, `?list_id=`) |
| GET | `/tasks/lists` | Reminders lists |
| GET | `/tasks/due?start=&end=` | Open tasks due in a window |
| GET | `/tasks/{id}` | One task |
| POST | `/tasks/` | Create `{title, due?, list_id?, notes?, priority?}` |
| PATCH | `/tasks/{id}` | Edit (`due: ""` clears the date) |
| POST | `/tasks/{id}/complete` | Tick off (`{completed: false}` re-opens) |
| DELETE | `/tasks/{id}` | Delete |

On the Jetson these return **503**, just like `/calendar`.

To turn the chat tools off without touching code: `SANA_ENABLE_REMINDER_TOOLS=0`.
