# Updating the in-app User Manual

Pages: `/admin/manual/` and `/me/manual/` list the topics; each topic has its own page at
`…/manual/topic/?id=<id>`. All text comes from one file:
`frontend/src/content/manual/manual.json`. Edit that file; no code changes are needed. Rebuild and
redeploy the frontend afterwards (the content is bundled into the static export).

It was converted once from section 3 of [the executive feature guide](../executive-feature-guide.md).
The two are not synced: editing the guide does not change the app.

## Structure

`groups[]` are the sidebar sections (`id`, `title`, `topics[]`). Each topic has:

| Field | Meaning |
| --- | --- |
| `id` | Unique; used in links such as `/admin/manual/topic/?id=attendance` (`/admin/manual/#attendance` also works). Do not rename casually. |
| `title` | Topic heading |
| `audience` | "Who can use it": `["admin"]`, `["employee"]` or both. Admins read every topic; employees only those listing `employee`. |
| `pages` | App paths shown under the title. `/admin/` paths are hidden from employees. |
| `what` | "What it is" |
| `items` | Optional bullet list under "What it is" |
| `steps` | Numbered "How to use". A plain string is shown to everyone who sees the topic; `{"text": "…", "role": "admin"}` limits a step (admins see all steps, employees only unmarked and `employee` steps). |
| `notes` | "Tips / Important notes" callouts |
| `related` | Ids of related topics |

Text supports `**bold**`, `*italic*` and `` `code` `` only.

Role filtering hides content in the interface only. The whole file ships to every signed-in browser, so
never put secrets or confidential details in it.

## Check

Run `npm test` in `frontend/`. It fails on duplicate ids, unknown roles or broken `related` links.
