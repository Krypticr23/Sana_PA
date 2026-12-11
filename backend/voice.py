"""
voice.py — SANA's local speech: Whisper for speech-to-text, Piper for
text-to-speech. Both run on this machine; no audio leaves it.

  transcribe(path)  -> text      (faster-whisper; Apple GPU, CPU fallback)
  speak(text)       -> WAV bytes (Piper)

Models load lazily on first use and stay in memory. Configuration:
  SANA_WHISPER_MODEL  Whisper size: tiny | base | small (default) | medium
  SANA_WHISPER_DEVICE mps (Apple GPU, default on Macs) | cpu
  SANA_PIPER_VOICE    Piper voice name (default en_US-lessac-medium)
  SANA_VOICE_DIR      where Piper voices live (default ~/.cache/sana/voices)

Get a voice once with:
  python -m piper_tts.download_voices en_US-lessac-medium --download-dir ~/.cache/sana/voices
"""

from __future__ import annotations

import io
import os
import re
import sys
import threading
import wave
from pathlib import Path
from typing import Optional

try:
    from faster_whisper import WhisperModel
    _STT_IMPORT_ERROR: Optional[Exception] = None
except Exception as exc:  # pragma: no cover - optional dependency
    WhisperModel = None
    _STT_IMPORT_ERROR = exc

try:
    from piper_tts import PiperVoice
    _TTS_IMPORT_ERROR: Optional[Exception] = None
except Exception as exc:  # pragma: no cover - optional dependency
    PiperVoice = None
    _TTS_IMPORT_ERROR = exc

WHISPER_MODEL = os.environ.get("SANA_WHISPER_MODEL", "small")
# Apple GPU measured ~2.5-3.7x faster than CPU on an M3 Pro with identical
# text. CTranslate2 calls its Metal backend experimental, so CPU is the fallback.
WHISPER_DEVICE = os.environ.get("SANA_WHISPER_DEVICE", "mps" if sys.platform == "darwin" else "cpu")
PIPER_VOICE = os.environ.get("SANA_PIPER_VOICE", "en_US-lessac-medium")
VOICE_DIR = Path(os.environ.get("SANA_VOICE_DIR", "~/.cache/sana/voices")).expanduser()

# Piper speaks roughly 15 chars/second; cap replies at about a minute and a half.
MAX_SPEAK_CHARS = 1400


class VoiceUnavailable(RuntimeError):
    """The model or library for this half of voice isn't installed here."""


_lock = threading.Lock()
_whisper = None
_whisper_device = None  # what actually loaded (after any fallback)
_piper = None


def _voice_path() -> Path:
    return VOICE_DIR / f"{PIPER_VOICE}.onnx"


def status() -> dict:
    return {
        "stt_available": WhisperModel is not None,
        "tts_available": PiperVoice is not None and _voice_path().exists(),
        "whisper_model": WHISPER_MODEL,
        "whisper_device": _whisper_device,
        "piper_voice": PIPER_VOICE,
        "voice_file": str(_voice_path()),
    }


def _get_whisper():
    global _whisper
    if WhisperModel is None:
        raise VoiceUnavailable(f"Speech-to-text isn't installed (pip install faster-whisper): {_STT_IMPORT_ERROR}")
    global _whisper_device
    with _lock:
        if _whisper is None:
            if WHISPER_DEVICE == "mps":
                try:
                    _whisper = WhisperModel(WHISPER_MODEL, device="mps", compute_type="float16")
                    _whisper_device = "mps"
                except Exception as exc:
                    print(f"[SANA] Whisper on Apple GPU failed ({exc}); using CPU")
            if _whisper is None:
                _whisper = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")
                _whisper_device = "cpu"
    return _whisper


def _get_piper():
    global _piper
    if PiperVoice is None:
        raise VoiceUnavailable(f"Text-to-speech isn't installed (pip install piper-tts): {_TTS_IMPORT_ERROR}")
    path = _voice_path()
    if not path.exists():
        raise VoiceUnavailable(
            f"Piper voice '{PIPER_VOICE}' isn't downloaded. Run: python -m piper_tts.download_voices "
            f"{PIPER_VOICE} --download-dir {VOICE_DIR}"
        )
    with _lock:
        if _piper is None:
            _piper = PiperVoice.load(path)
    return _piper


def transcribe(audio_path: str) -> str:
    """Speech in any container ffmpeg understands (m4a, webm, wav...) -> text."""
    segments, _info = _get_whisper().transcribe(
        audio_path,
        beam_size=1,
        vad_filter=True,  # skip leading/trailing silence from push-to-talk
        condition_on_previous_text=False,
    )
    return " ".join(s.text.strip() for s in segments).strip()


def _speakable(text: str) -> str:
    """Strip Markdown so Piper reads words, not symbols."""
    t = re.sub(r"```.*?```", " (code omitted) ", text, flags=re.S)
    t = re.sub(r"`([^`]*)`", r"\1", t)
    t = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", t)  # [label](url) -> label
    t = re.sub(r"[*_#>]+", "", t)
    t = re.sub(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F\u200D]+", "", t)  # emoji
    t = re.sub(r"^\s*[-•]\s+", "", t, flags=re.M)
    t = re.sub(r"\s+—\s+", ", ", t)
    # Each line is its own thought: end it with a pause unless it already has one.
    t = re.sub(r"([^.!?:;,\s])[ \t]*\n", r"\1.\n", t)
    t = re.sub(r"\s+", " ", t).strip()
    if len(t) > MAX_SPEAK_CHARS:
        cut = t.rfind(". ", 0, MAX_SPEAK_CHARS)
        t = t[: cut + 1 if cut > 0 else MAX_SPEAK_CHARS] + " The rest is on screen."
    return t


def speak(text: str) -> bytes:
    """Text (Markdown allowed) -> a complete WAV file as bytes."""
    clean = _speakable(text)
    if not clean:
        raise ValueError("Nothing to say.")
    voice = _get_piper()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        voice.synthesize_wav(clean, wav)
    return buf.getvalue()
