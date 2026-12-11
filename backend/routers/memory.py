"""
Memory router — view and edit what SANA remembers about the user.

Mounted by main.py at prefix "/memory". The chat agent writes facts with its
remember_fact / forget_fact tools; these endpoints let the app show them and
let the user delete (or add) facts by hand. Works on every server.
"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from routers.chat import agent

router = APIRouter()


class FactBody(BaseModel):
    fact: str


@router.get("/{user_id}")
def list_facts(user_id: str):
    facts = agent.memory.get_facts(user_id)
    return {"count": len(facts), "facts": facts}


@router.post("/{user_id}", status_code=201)
def add_fact(user_id: str, body: FactBody):
    try:
        return agent.memory.add_fact(user_id, body.fact)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.delete("/{user_id}/{fact_id}")
def delete_fact(user_id: str, fact_id: str):
    if not agent.memory.delete_fact(user_id, fact_id):
        raise HTTPException(status_code=404, detail="Fact not found")
    return {"status": "deleted", "fact_id": fact_id}
