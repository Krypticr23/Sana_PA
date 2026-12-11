"""
memory_tools.py — LLM tools for SANA's long-term memory of the user.

Unlike calendar/reminder writes these are NOT confirm-first: remembering a
fact is low-stakes, every fact is visible (and deletable) in the app, and the
system prompt tells SANA to say out loud what it saved or forgot.
"""

from __future__ import annotations

import json
from typing import Any

from agent.memory import MemoryManager

MEMORY_TOOLS: list[dict] = [
    {
        "type": "function",
        "function": {
            "name": "remember_fact",
            "description": (
                "Save a lasting fact about the user so you know it in future "
                "conversations (preferences, people, routines, goals). Write it as "
                "one short third-person sentence, e.g. 'Prefers gym in the morning'. "
                "Don't save one-off details, secrets, or passwords."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "fact": {"type": "string", "description": "The fact, one short sentence."}
                },
                "required": ["fact"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "forget_fact",
            "description": (
                "Delete a saved fact by id (ids are listed under 'What you know "
                "about the user'). Use when the user asks you to forget something "
                "or a fact is out of date — then remember_fact the new version."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "fact_id": {"type": "string", "description": "Id of the fact to delete."}
                },
                "required": ["fact_id"],
            },
        },
    },
]

MEMORY_TOOL_NAMES = {t["function"]["name"] for t in MEMORY_TOOLS}


class MemoryToolkit:
    """Dispatches memory tool calls for one user against the MemoryManager."""

    def __init__(self, memory: MemoryManager):
        self.memory = memory

    def dispatch(self, user_id: str, name: str, arguments: Any) -> dict:
        try:
            # Models sometimes emit arguments as a JSON string.
            args = json.loads(arguments) if isinstance(arguments, str) else (arguments or {})
            if name == "remember_fact":
                fact = self.memory.add_fact(user_id, str(args.get("fact", "")))
                return {"status": "remembered", "fact": fact}
            if name == "forget_fact":
                fact_id = str(args.get("fact_id", ""))
                if not self.memory.delete_fact(user_id, fact_id):
                    return {"status": "error", "message": f"No fact with id {fact_id!r}."}
                return {"status": "forgotten", "fact_id": fact_id}
            return {"status": "error", "message": f"Unknown tool: {name}"}
        except (ValueError, AttributeError) as exc:  # json errors are ValueErrors
            return {"status": "error", "message": str(exc)}
