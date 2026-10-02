# Decisions

Short records of choices that shape the codebase. Add one when introducing a
dependency or departing from an existing pattern.

| # | Decision | Why |
| --- | --- | --- |
| 1 | The API has no runtime; runners own files, git and containers | A runner can live on any machine (server, GPU desktop); the API stays a stateless broker and never executes untrusted code |
| 2 | The runner drives Docker through the `docker` CLI | Present wherever Docker is, makes `--gpus` and interactive `exec` trivial, no SDK to track |
| 3 | The web app is a static SPA that calls the API directly (CORS + cookie) | No proxy layer to keep in sync; deployable to any static host; web and API must share a parent domain |
| 4 | Yjs for canvas, notes and spec, persisted by the runner as plain files under git | Live collaboration with files as the durable, agent-editable form |
| 5 | PGlite when `DATABASE_URL` is unset (development and tests) | Zero-setup Postgres semantics; production always uses a real server |
| 6 | Agent credentials are a sealed bundle in the API database, materialised on a runner only for the duration of a turn | A user's account works on any runner; tokens are not left on disk |
| 7 | The canvas is hand-written DOM + SVG | Blocks are rich DOM (editors, code); a canvas library would fight that |
| 8 | Tiptap (headless) for rich text | Collaborative rich-text editing is not reasonable to rewrite; all chrome and styling stay ours |
| 9 | One POSIX user per workspace, group per org, home = workspace | Kernel-level isolation between workspaces; `~` is the workspace, `~/<container>` a task |
| 10 | SigV4 presigning is written in-repo | ~100 lines with WebCrypto; avoids pulling the AWS SDK into the API |

## Allowed third-party UI/runtime libraries

Svelte, SvelteKit, Tailwind, Geist fonts (self-hosted), Monaco, xterm.js,
Yjs, Tiptap core + ProseMirror, highlight.js, marked, DOMPurify, Hono, zod,
drizzle, postgres.js, PGlite, jose, openapi-fetch. Anything else needs a row
above. No design frameworks and no icon packages.
