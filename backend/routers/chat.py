import json

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from typing import Optional
import traceback
import httpx

from agent.core import AgentCore, ModelNotAvailable

router = APIRouter()
agent = AgentCore()


class ChatRequest(BaseModel):
    message: str
    user_id: str = "krishna"
    conversation_id: Optional[str] = None
    think: Optional[bool] = None  # per-message "think harder"; None = server default


class ChatResponse(BaseModel):
    response: str
    conversation_id: str


@router.post("/", response_model=ChatResponse)
async def chat(request: ChatRequest):
    try:
        conv_id = request.conversation_id
        if conv_id == "string":
            conv_id = None

        result = await agent.chat(
            user_id=request.user_id,
            message=request.message,
            conversation_id=conv_id,
            think=request.think,
        )
        return ChatResponse(**result)
    except ModelNotAvailable as e:
        raise HTTPException(status_code=503, detail=str(e))
    except httpx.ConnectError:
        raise HTTPException(status_code=503, detail="Ollama isn't running on the server. Start the Ollama app, then try again.")
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/stream")
async def chat_stream(request: ChatRequest):
    """Same as POST /chat/ but streams newline-delimited JSON events (see
    AgentCore.chat_stream) so the app can show the reply as it's written.
    Failures arrive as a final {"type": "error", "detail": ...} event."""
    conv_id = request.conversation_id if request.conversation_id != "string" else None

    async def events():
        try:
            async for event in agent.chat_stream(request.user_id, request.message, conv_id, request.think):
                yield json.dumps(event) + "\n"
        except ModelNotAvailable as e:
            yield json.dumps({"type": "error", "detail": str(e)}) + "\n"
        except httpx.ConnectError:
            yield json.dumps({"type": "error", "detail": "Ollama isn't running on the server. Start the Ollama app, then try again."}) + "\n"
        except Exception as e:
            traceback.print_exc()
            yield json.dumps({"type": "error", "detail": str(e)}) + "\n"

    # no-transform/X-Accel-Buffering stop proxies from holding the stream back.
    return StreamingResponse(
        events(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


@router.get("/history/{user_id}")
async def get_conversations(user_id: str):
    return agent.memory.get_conversations(user_id)


@router.get("/history/{user_id}/{conversation_id}")
async def get_conversation(user_id: str, conversation_id: str):
    return agent.memory.get_history(user_id, conversation_id)


@router.delete("/history/{user_id}/{conversation_id}")
async def delete_conversation(user_id: str, conversation_id: str):
    ok = agent.memory.delete_conversation(user_id, conversation_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return {"status": "deleted", "conversation_id": conversation_id}


@router.delete("/history/{user_id}")
async def delete_all_conversations(user_id: str):
    count = agent.memory.delete_all_conversations(user_id)
    return {"status": "deleted", "count": count}
