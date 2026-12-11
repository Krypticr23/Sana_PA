"""
Voice router — local speech for SANA (see voice.py).

Mounted by main.py at prefix "/voice":
  POST /voice/transcribe   multipart field "audio" -> {"text": ...}
  GET  /voice/speak?text=  -> audio/wav (GET so the app's audio player can
                              stream it straight from a URL)
  GET  /voice/status       -> what's installed
"""

import asyncio
import os
import tempfile

from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import Response

import voice

router = APIRouter()

# Push-to-talk clips are short; this is ~10 minutes of compressed speech.
MAX_UPLOAD_BYTES = 25 * 1024 * 1024


@router.get("/status")
def voice_status():
    return voice.status()


@router.post("/transcribe")
async def transcribe(audio: UploadFile = File(...)):
    data = await audio.read()
    if not data:
        raise HTTPException(status_code=400, detail="The recording was empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="That recording is too long.")
    suffix = os.path.splitext(audio.filename or "")[1] or ".m4a"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as f:
        f.write(data)
        path = f.name
    try:
        # Whisper is CPU-heavy and blocking; keep the event loop free.
        text = await asyncio.to_thread(voice.transcribe, path)
    except voice.VoiceUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Couldn't understand that audio: {exc}")
    finally:
        os.unlink(path)
    return {"text": text}


@router.get("/speak")
async def speak(text: str = Query(..., max_length=6000)):
    try:
        wav = await asyncio.to_thread(voice.speak, text)
    except voice.VoiceUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return Response(content=wav, media_type="audio/wav", headers={"Cache-Control": "no-store"})
