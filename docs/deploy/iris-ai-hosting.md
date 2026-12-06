# Hosting Iris AI in Production

Iris uses any OpenAI-compatible `/chat/completions` endpoint configured via environment variables in `backend/.env` (never committed to git).

## Environment Variables

```env
IRIS_ENABLED=true
IRIS_LLM_PROVIDER=ollama          # "ollama" or "openai_compatible"
IRIS_LLM_BASE_URL=https://your-llm-host.example.com/v1
IRIS_LLM_API_KEY=                 # required for hosted APIs; optional for private Ollama
IRIS_TEXT_MODEL=qwen2.5:7b
IRIS_VISION_MODEL=qwen2.5vl:7b    # optional; enables image & video attachment analysis
IRIS_ATTACHMENTS_ENABLED=true
IRIS_TIMEOUT=120
```

> Legacy `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`, and `AI_TIMEOUT` variables remain supported as fallbacks when the corresponding `IRIS_*` variable is empty.
> When `IRIS_VISION_MODEL` is empty or `IRIS_ENABLED=false`, the attach button in the Iris UI is shown disabled with the reason.
>
> To verify a provider from the cPanel server, run `cpanel_tools/iris_check.py` (see `release/IRIS-DEPLOY.md`).

### Video Analysis (`ffmpeg`)

Video uploads require `ffmpeg` (and `ffprobe`) on `PATH` to extract up to 8 frames and audio:
- **Windows (local dev):** `winget install Gyan.FFmpeg` (restart terminal afterward).
- **Linux / VPS / cPanel:** `sudo apt install -y ffmpeg` (Ubuntu/Debian) or ask your host to enable `ffmpeg`.
- If `ffmpeg` is absent, image uploads still work (when `IRIS_VISION_MODEL` is set) and video analysis cleanly reports `"Video analysis isn't available on this server."` without crashing.

---

## Option A: Self-Hosted Ollama on a Small VPS

Shared cPanel hosting cannot run local LLM weights. Run Ollama on a separate VPS (or office server with HTTPS):

1. Install Ollama on the VPS and pull the model:
   ```bash
   ollama pull qwen2.5:7b
   ```
2. Expose Ollama behind Nginx/Caddy with TLS and bearer-token auth (never expose port `11434` unauthenticated to the public internet).
3. In cPanel `backend/.env`:
   ```env
   IRIS_ENABLED=true
   IRIS_LLM_PROVIDER=ollama
   IRIS_LLM_BASE_URL=https://<OWNER: ollama-vps-domain>/v1
   IRIS_LLM_API_KEY=<OWNER: proxy-bearer-token>
   IRIS_TEXT_MODEL=qwen2.5:7b
   ```
   If `IRIS_LLM_BASE_URL` omits `/v1` while `IRIS_LLM_PROVIDER=ollama`, the backend automatically appends `/v1`.

---

## Option B: Hosted OpenAI-Compatible API (OpenAI / Groq / OpenRouter / Together)

1. Obtain an API key from your provider.
2. In cPanel `backend/.env`:
   ```env
   IRIS_ENABLED=true
   IRIS_LLM_PROVIDER=openai_compatible
   IRIS_LLM_BASE_URL=https://api.openai.com/v1
   IRIS_LLM_API_KEY=<OWNER: provider-api-key>
   IRIS_TEXT_MODEL=gpt-4o-mini
   ```

---

## Option C: Disable Iris Cleanly on cPanel

If you do not want to connect an LLM yet:

```env
IRIS_ENABLED=false
```

When `IRIS_ENABLED=false` (or when the upstream LLM is unreachable/times out), Iris chat degrades gracefully with `"Iris is offline right now"` and never returns HTTP 500. The rest of the ERP (attendance, payroll, leave, tasks, complaints, Stellar sync) operates normally.

## Always-on AI (primary + fallback)

Istiak AI answers through a primary provider and falls back to a second one, so one outage never shows "offline".

| Setting | Meaning |
| --- | --- |
| `IRIS_CHAT_PROVIDER` | Primary. `gemini` when `GEMINI_API_KEY` is set, otherwise `ollama`. |
| `IRIS_FALLBACK_PROVIDER` | Used for a request when the primary fails twice (default `ollama`). |
| `IRIS_REQUEST_TIMEOUT` | Seconds to wait for the next piece of a streamed answer (default `120`). |
| `OLLAMA_NUM_CTX` | Context window requested from Ollama (default `8192`). Older history is trimmed to fit. |

- **Production on cPanel / shared hosting: Gemini only.** Ollama cannot run there. Set `IRIS_CHAT_PROVIDER=gemini`, `IRIS_FALLBACK_PROVIDER=` (empty) and `GEMINI_API_KEY` in the server `.env`. If Gemini is down the user sees "Istiak AI is temporarily unavailable" with Retry.
- **Local development: Ollama.** Keep the model loaded and start Ollama with Windows: set the user environment variable `OLLAMA_KEEP_ALIVE=-1`, then put a shortcut to `ollama app.exe` in `shell:startup`. The first answer after a cold start can take a minute while the model loads.
- **Status.** `GET /api/v1/admin/ai/health` (admin only) returns `{primary, fallback, active}` with no secrets. The Istiak AI header dot is green (primary OK), amber (on the fallback) or red (nothing reachable), refreshed every 60 seconds.
