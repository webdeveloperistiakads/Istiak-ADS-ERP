# Frontend

Run `npm install` and `npm run dev`. Copy `.env.example` to `.env.local` for local configuration.
Development defaults to the real HTTP adapter (`http`). Set `NEXT_PUBLIC_API_MODE=mock` only
if you explicitly want the mock adapter. Production builds always require/force `http`.
`DJANGO_DEV_ORIGIN=http://127.0.0.1:8000` proxies `/api` requests to Django during `next dev`.

Demo logins and the mock adapter are development tools: the login box is hidden in HTTP mode
and every production build. Production always selects the HTTP adapter, regardless of a leftover
mock setting. Mock modules load only when a development mock API method is called.
`NEXT_PUBLIC_SHOW_DEMO_LOGINS=false` also hides the box during mock development.

Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` to verify changes.
Production exports need a same-origin `/api` backend proxy (the development proxy is not exported).
