# Hosting Iris AI in Production

Iris uses any OpenAI-compatible `/chat/completions` endpoint configured via environment variables in `backend/.env` (never committed to git).

## Environment Variables

```env
IRIS_ENABLED=true
IRIS_LLM_PROVIDER=ollama          # "ollama" or "openai_compatible"
IRIS_LLM_BASE_URL=https://your-llm-host.example.com/v1
IRIS_LLM_API_KEY=                 # required for hosted APIs; optional for private Ollama
IRIS_TEXT_MODEL=qwen2.5:7b
IRIS_TIMEOUT=120
```

> Legacy `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`, and `AI_TIMEOUT` variables remain supported as fallbacks when the corresponding `IRIS_*` variable is empty.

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
