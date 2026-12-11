# Morning brief & long-term memory

## Morning brief

`GET /brief/` collects today's calendar events, reminders due today, and overdue
reminders, then asks the model for a short spoken-style summary. Read-only.

- `?summary=false` skips the model and returns just the data (fast). The app
  calls this first so the screen fills instantly, then fetches the summary.
- On the Jetson, calendar/reminders come back empty with `available: false`.

**Notification.** In the app: Settings → Morning Brief → turn on the daily
notification and pick a time. It's a *local* notification scheduled on the
phone (expo-notifications) — no push server, nothing leaves the device. Tapping
it opens the Brief screen, which then fetches from SANA. Works in Expo Go.

## Long-term memory

SANA keeps short facts about you ("Supports Ferrari in F1", "Gym before
class on weekdays") in the `user_facts` table of `sana.db`. Every fact is added
to the system prompt, so SANA knows them in every conversation.

- The model saves facts with `remember_fact` and removes them with
  `forget_fact` when you say "remember..." / "forget..." or a fact changes.
  It says what it saved; it's told never to store passwords or secrets.
- See and delete them in the app: Settings → What SANA Remembers.
- REST: `GET /memory/{user_id}`, `POST /memory/{user_id}` `{fact}`,
  `DELETE /memory/{user_id}/{fact_id}`.
- Memory tools need a tool-capable model, so they're on by default on the Mac
  and off on the Jetson's 1b model. Override: `SANA_ENABLE_MEMORY_TOOLS=1|0`.
  Facts are still shown to the model everywhere.

## Model

`run_mac.sh` now defaults to **qwen3.5:35b** (mixture-of-experts: ~22 GB, but
only ~3B parameters active per token, so it's fast on an M3 Pro with 36 GB)
with thinking off (`SANA_THINK=false`). Use `SANA_THINK=true` for harder
questions, or `SANA_MODEL=qwen2.5:14b` on a smaller machine.
