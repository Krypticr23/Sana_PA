# Voice

Talk to SANA and hear it answer. Everything runs on the Mac: no audio leaves it.

- **Speech → text:** [faster-whisper](https://github.com/SYSTRAN/faster-whisper)
  (`small` model) on the Apple GPU, falling back to CPU. ~0.5 s for a short
  question on an M3 Pro.
- **Text → speech:** [Piper](https://github.com/OHF-Voice/piper1-gpl), voice
  `en_US-lessac-medium`. ~1 s for a long reply. Markdown and emoji are
  stripped first so it reads words, not symbols.

## In the app

- Empty message box → the **mic** button. Tap it, talk, tap ✓ to send (✕ to
  cancel). SANA answers out loud; tap **Stop** on the "SANA is speaking" bar.
- Every reply has a **Read aloud** button.

## Setup (one-time, Mac)

`pip install -r requirements.txt` installs both libraries (run_mac.sh does it).
The Whisper model downloads itself on first use. Get the Piper voice once:

```bash
python -m piper_tts.download_voices en_US-lessac-medium --download-dir ~/.cache/sana/voices
```

## API

| Method | Path | What |
|---|---|---|
| POST | `/voice/transcribe` | multipart `audio` (m4a, webm, wav…) → `{"text"}` |
| GET | `/voice/speak?text=` | → `audio/wav` |
| GET | `/voice/status` | what's installed and which device Whisper uses |

Settings: `SANA_WHISPER_MODEL` (tiny/base/small/medium), `SANA_WHISPER_DEVICE`
(mps/cpu), `SANA_PIPER_VOICE`, `SANA_VOICE_DIR`.
