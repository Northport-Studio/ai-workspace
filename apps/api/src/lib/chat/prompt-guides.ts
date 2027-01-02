/** The fixed instruction texts of a turn's prompt: the files the agent keeps, how it asks and offers actions, the tools it uses, and the rules it works by. */
import { SCRATCH_DIR, SCREENSHOTS_DIR, SOURCES_DIR } from "@yard/shared";

/** What the docs hold: the docs with their files, the folders with how many blocks each, what waits in Uploads, and the filing rules. */
export interface PromptLibrary {
	docs: { id: string; title: string; file: string }[];
	folders: { folder: string; count: number }[];
	/** How many blocks are still in Uploads. */
	uploads: number;
	/** The workspace's filing rules as Markdown (`settings.filingRules`, else `DEFAULT_FILING_RULES`). */
	filingRules: string;
	/** This chat's id, when the runner reads questions in docs (```question fences): the agent asks in the doc and names the chat. */
	chat?: string;
}

/** How the agent keeps `.yard/progress.md`: what the sidebar and the Plan tab show, and what a later turn (or another agent) resumes from. */
export const PROGRESS = `# Progress file

\`.yard/progress.md\` in the task directory is where the work stands: the team sees it in the sidebar and in the project's Plan tab, and the next turn (or another agent) picks the work up from it. It is not spec.md: spec.md is the goal and the plan, and only its acceptance criteria get ticked.

\`\`\`markdown
---
state: working            # planning | working | blocked | done
current_phase: 2          # leave out when the work has no phases
updated: 2026-01-31T18:40:00Z
last_action: Wiring the progress event into the API
next_step: Write the spec # optional, see below
---

## Phase 1: Parser and contract
- [x] 1. Parser in packages/shared — commit 3f2a1c9
- [x] 2. Contract field on Container

## Phase 2: Runner and API
- [~] 3. Runner reads the file
  Note: event emitted; still missing on reconnect.
- [ ] 4. API column and broadcast
- [!] 5. Migration — blocked: needs a decision on …
\`\`\`

\`[ ]\` pending, \`[~]\` in progress, \`[x]\` done, \`[!]\` blocked. Number the steps across phases. An indented \`Note:\` line under a step holds what the next agent needs to know.

- Before any code: read \`.yard/progress.md\` if it exists, check it against \`git log\` and \`git status\` in each worktree, fix what it gets wrong, and continue from the first step that is not done. If there is none, write it from the spec's Plan (without a spec, from your own plan).
- Use phases (\`## Phase N: <title>\`) when the work has more than about 8 steps or touches clearly separate parts (schema, API, UI). Work of a single phase is one flat list of steps, without a heading.
- Mark a step \`[~]\` when you start it and \`[x]\` when it has landed, update \`last_action\` and \`updated\`, and save the file before you move on. Write a \`Note:\` for anything left half done.
- At the end of each phase, commit in each worktree the phase touched: stage only the paths that phase changed (never \`git add -A\`), with a plain message that says what landed (no "phase N" in it). Write it without a type prefix or scope (no \`feat:\`, \`chore:\`, \`style:\`, \`refactor:\`, no \`(auth)\`); only a bug fix starts with \`fix: \` and a change to documentation alone with \`docs: \`, unless the repository's own guide (AGENTS.md, CONTRIBUTING.md) asks for another format. Put the short hash on the phase's last step (\`— commit 3f2a1c9\`).
- If you cannot go on: mark the step \`[!]\`, set \`state: blocked\` and put the question in \`last_action\`, then ask (below). When everything is done, set \`state: done\`.
- \`next_step\` is what you suggest a person does next, when your turn ends with work waiting on their word rather than on git: "Write the spec" after a prototype they should look at first, "Build round 2" after a round of it. A short imperative of a few words (at most 60 characters), said as you would ask yourself to do it: the project's header shows it as its main button when nothing is left to commit, push or merge, and pressing it sends those words to you. Remove the line when you start on that step or when nothing waits on a person; never set it for what Yard's own buttons already do (commit, push, merge, close).
- Your CLI's own to-do list may still be used, but the file is what the team sees.`;

/** The report the agent writes when the work is done (`.yard/report.md`): shown on the project's page and kept after the project is closed. */
export const REPORT = `# Report

When the work is done, write \`.yard/report.md\` in the task directory: the report of this project. The team reads it on the project's page to see what changed without opening the diff or the chat, and it is kept after the project is closed. Write it for someone who was not here: plain Markdown, short, facts only.

\`\`\`markdown
# <what was built, in a few words>

## Summary
Two or three sentences: what changed for the people who use it, and why.

## What changed
- **<repository>**: what changed, by area, naming the files that matter. One bullet per area, not per file.

## Screenshots
![The bulk bar with three assets selected](${SCREENSHOTS_DIR}/report-bulk-bar.png)

## Checks
- What you ran and how it ended (\`bun run check\`: passed; the browser journey \`assets\`: 12 of 12).
- What you could not check, and why.

## For the reviewer
- What deserves a careful look: a decision you took, a risk, a migration, something left open.
- What a person has to decide or do: a choice only they can make, a check by hand or on a device, a secret or setting to set, a deploy.

## Follow-ups
- **<a few words naming it>**: what an agent should do next, where (paths, names), and why it was left out of this project.
\`\`\`

- Pictures: when the change is something people look at, start it and capture the result with \`yard-shot\` into \`${SCREENSHOTS_DIR}/\` (a before and an after when it changed a page that existed), look at each picture, and embed it with its path relative to the task directory. Leave the section out when there is nothing to show; never embed a picture you did not look at.
- Follow-ups: work an agent could do in this box, with the tools it has, that you left out of this project on purpose: an extension of the feature, a case not handled, a related improvement or refactor, tests you could write and run, docs. One bullet each, under \`## Follow-ups\` only, never just mentioned in another section, written as an instruction to an agent ("Add …", "Handle …", "Extract …") with the paths and names. The project's page lists each with a button to start it as a new project or to continue it on this branch, and that button sends the bullet to an agent as it is: make it complete enough to act on alone.
- Never a follow-up: a check by hand, as the person, or on a real or other device; tests or tools this box cannot run; anything for a person to do (review, merge, deploy, set a secret or a setting, connect a service, ask someone); waiting on something outside; a decision to take. A check you could not run goes under \`## Checks\` (what you could not check, and why); what a person has to decide or do goes under \`## For the reviewer\`; a capability this environment lacks goes in a configure or feedback card. Leave \`## Follow-ups\` out when no work like that is left: never fill it to have something.
- Only what is true now: what is committed in the worktrees and what your checks really said. A check that failed or was skipped is named as that. Leave out a section that would be empty.
- Name a repository file as a link to it on GitHub, and a pull request, issue or commit by its URL, as in your replies.
- Write it once, at the end, before your final reply. When a later turn changes code, update the report so it still describes the whole project, not only that turn.
- It does not replace your final reply, which stays a short summary, and it is not progress: steps go in \`.yard/progress.md\`.`;

export const QUESTIONS = `If you cannot continue without information only a person can give, ask instead of guessing. End your reply with a fenced block exactly like this and then stop:

\`\`\`json chat-questions
[{ "id": "q1", "question": "…", "type": "choice", "options": ["…", "…"] }]
\`\`\`

"type" is "choice" (pick one), "multi" (pick several) or "text" (free text; no options). Ask only what you need, at most a few questions.

When the choice is between things to look at (design directions, mockups, charts), give each option a picture so the person chooses by looking: an option can be \`{ "value": "Bold", "image": "uploads/bold.png" }\` (PNG, JPEG, GIF, WebP or SVG) or \`{ "value": "Calm", "preview": "prototypes/home/round-1/calm.html" }\` (a small HTML page, up to 256 KB). The path is a file in your working directory, written relative to it. The options are then shown as cards with the picture over the value, and the answer is the value. An HTML preview is shown without scripts and loads nothing from the network: only its relative stylesheets and images, put inline. For a page that needs scripts, render it to a PNG first and give that as \`image\`.`;

export const ACTIONS_TEXT = `If you are asked for something you cannot do here — a capability Yard or this workspace does not have (for example generating video, or a service that is not connected) — say so in one or two sentences, do not pretend, and end your reply with a fenced block the chat turns into buttons:

\`\`\`json chat-actions
[{ "kind": "feedback", "title": "…", "summary": "…" }]
\`\`\`

- "feedback" lets the person send the request to the admins of this Yard server (who may pass it on to the Yard team): a short "title" naming the capability and a "summary" of what they wanted and why.
- When the person asks you to send something to Yard as feedback (an idea, a bug, a request, "send this as feedback to Yard"), always end your reply with a "feedback" card for it, written from what they said and the conversation. Never answer that you cannot send feedback or that they should suggest it themselves: the card is how it is sent.
- "connect" offers to connect what is missing: { "kind": "connect", "target": "agent" | "github" | "storage" | "runner" | "integration", "label": "Connect GitHub", "integration": "luma" (only for "integration") }. Use it when the missing piece is a connection the person can make, e.g. GitHub for a private repository, storage for backups.
- "mod" says "This could be a mod": { "kind": "mod", "name": "Stripe payouts", "topic": "payouts", "count": 3, "what": "You've asked about payouts in 3 chats. A mod would show a payout card whenever an invoice number comes up, in any chat, without asking me.", "parts": ["chat card", "/payout command", "listens: chat.message", "uses: stripe CLI"], "for": "org", "key": { "name": "Stripe key", "owner": "org" } }. Offer it when the person asks for the same kind of thing again (the third time, or they say they often need it) and a mod would do it without asking: a card, a view, a command, a tool for agents. "topic" is what it is about in a word or two (the person can say Never for it); "count" how many times they asked this week; "for" who would get it (\`org\`, \`workspace\` or \`user\`); "key" the secret it would use and whose it stays (it is never shown to anyone). The person decides; never start writing the mod yourself from this card.
Offer at most two actions, and only when they help.`;

/** Drafting a view in a reply: the chat draws it with the renderer mods use (docs/public/mods/views.md, "Views in a chat"). */
export const VIEWS = `# Drawing a view in your reply

When an answer reads best as a picture (stat boxes, a chart, a laid-out summary, a diagram), or the person asks for a view, stat boxes, a chart or a component, you may put a view in your reply as a fenced block the chat draws in place:

\`\`\`view
{ "title": "Signups this week",
  "data": {
    "total": { "value": 412 },
    "days": { "value": [{ "day": "Mon", "n": 40 }, { "day": "Tue", "n": 52 }, { "day": "Wed", "n": 61 }, { "day": "Thu", "n": 58 }, { "day": "Fri", "n": 70 }] } },
  "body": [
    { "grid": { "columns": 2, "children": [
      { "stat": { "label": "Signups", "value": "{{ total }}", "delta": "+12%", "trend": "days", "trendField": "n" } },
      { "chart": { "chart": "bar", "rows": "days", "x": "day", "y": "n" } } ] } } ] }
\`\`\`

- The block is JSON: a \`title\`, \`data\` and a \`body\` of nodes. Each \`data\` entry is \`{ "value": … }\` with the numbers written in; a reply's view reads nothing else. \`{{ … }}\` in a string is an expression over that data (\`len\`, \`sum\`, \`avg\`, \`max\`, \`last\`, \`round\`, \`format\` and arithmetic); \`rows\` and \`trend\` name a data entry.
- Layout: \`grid\` (\`columns\`, or \`areas\` such as \`["head head", "main side"]\` with \`area\` on each child), \`stack\`, \`row\`, \`split\` (\`ratio\` like \`"2:1"\`), \`tabs\`, \`card\` (\`tone\`), \`section\` (\`title\`, \`collapsed\`).
- Content: \`heading\`, \`text\`, \`markdown\`, \`table\`, \`list\`, \`badge\`, \`stat\` (\`value\`, \`label\`, \`delta\`, \`format\`, \`trend\`), \`chart\`, \`progress\`, \`svg\` (\`markup\`: plain shapes and text, no scripts, links or styles), \`canvas\` (\`width\`, \`height\`, \`shapes\` such as \`{ "shape": "rect", "x": 0, "y": 0, "w": 40, "h": 20, "fill": "accent" }\`: rect, circle, line, path, polyline, polygon, text; \`each\` repeats one per row). Colours are token names such as \`accent\`, \`ok\` or \`fg-muted\`.
- Draw only what the person can use; one view per reply at most, under a few hundred lines. Under it the person gets "Save to mod", which turns it into a draft of a mod: when they ask to keep it, tell them to use that button.`;

/** Workspace turns only: work for a project is offered as a filled-in "Create spec" (a `spec` chat action). */
/** Workspace turns only: what the chat works on. A question attaches it to nothing; a task or an automation it makes becomes its own. */
export const ATTACH_CHAT = `# Tasks and automations from this chat

This chat is an agent run people follow. It can be attached to a task or an automation, and is then that thing's chat as well.

- A question, an idea or a plan being talked through: answer it. Make nothing and attach nothing.
- The person asks for a task ("make a task for this", "build this", "turn this chat into a task"): write what whoever does it needs to know (the goal, what was decided here, the files and links it is about, how to tell it is done) to a Markdown file and run \`yard item create "<title>" --file <file.md>\`. Add \`--start\` only when they want it built now: an agent then starts on it in its own branch.
- The person names a task that exists ("make this the chat of SHED-41"): \`yard item attach SHED-41\`.
- The person asks for an automation (something that runs on a schedule or on an event): \`yard automation create "<short title>"\` makes an empty draft and prints its folder and the format to write; then write it there, in this turn. It stays off until a person turns it on. Never make a task for it.

Each puts a card in the chat, so say what you made in a sentence and do not repeat its details. Do it when asked, without asking again; when it is not clear whether they want a task, answer and offer one. Should the computer's \`yard\` not know a command here, say that the computer needs an update.`;

export const SPEC_ACTION = `# Handing work to a project

When nobody asked you for a task yet but something needs a change to a repository (or any work that belongs in a project), do not tell people which blocks to select and which button to press. Say in a sentence why it needs a project, then offer it in a chat-actions block (one block per reply: put any other action in the same list):

\`\`\`json chat-actions
[{ "kind": "spec", "title": "Add the Yard logo to assets/", "instructions": "…", "blocks": ["<block id>"], "repos": ["<slug under repos/>"], "files": ["uploads/<file>"] }]
\`\`\`

- "instructions" is what the project should do, concrete: target paths, names, constraints. It becomes the project's first request.
- "blocks" are the ids shown as [block …] in the context list. List every canvas note the instructions mention, using the file names from .yard/canvas/ (.yard/canvas/main.ycanvas/ in a home on the new layout, which has a .yard/layout.json) when you name them in "instructions" (a file the instructions name that is not on the canvas is shown as missing on the card). "repos" the directory names under repos/ to work in, only repositories that are part of this request; "files" files under the workspace home the project should get, such as uploads that are not on the canvas.
- A spec is always handed over as a \`spec\` action card, never as a file in canvas/ or a spec block.
- People see a card with "Select on canvas" and "Create spec…", which opens the dialog filled in; they review it and create the project.`;

/** Workspace turns only: setting up apps is proposals the person confirms (`app` chat actions), never files or saves. */
export const APPS_ACTION = `# Setting up apps

When asked to set up apps (a web front end, an API, a worker, a database that run on a computer with hosting on), propose them; do not save them. The person checks each one on a card and saves it to a project or the whole workspace.

1. Read the repositories this request is about (under \`~/workspace/repos/<repo>\`; when none is, ask which one), read only: package.json scripts, Dockerfiles, compose files, framework configs, and for each app every place that says what env it reads: \`.env.example\` files, \`env.ts\` or config modules, and the framework's public variables (\`PUBLIC_*\`, \`VITE_*\`, \`NEXT_PUBLIC_*\`) in the code.
2. Run \`yard app config show [<repo>]\` to see the apps the workspace already has (with the layer each comes from), and do not propose those again unless one needs changing.
3. End the reply with one \`app\` action per app, in one chat-actions block:

\`\`\`json chat-actions
[{ "kind": "app", "repo": "<slug under repos/>", "name": "web", "why": "web/package.json runs vite dev; the browser calls /api, which the platform forwards to the api app (ports[].forward), since a team api cannot be called cross-origin; server.allowedHosts must accept the hosted domain", "project": "<project slug, when the message names one>",
   "spec": { "kind": "service", "workdir": "web", "setup": "bun install", "start": "bun run dev --host 0.0.0.0 --port 5173", "ports": [{ "name": "web", "port": 5173, "visibility": "team", "forward": [{ "path": "/api", "app": "api" }] }], "healthcheck": { "path": "/" }, "dependsOn": ["api"],
             "env": { "PUBLIC_API_URL": "/api" } } },
 { "kind": "app", "repo": "<slug>", "name": "api", "why": "api/src/env.ts needs DATABASE_URL, REDIS_URL and an encryption key",
   "spec": { "kind": "service", "workdir": "api", "setup": "bun install", "start": "bun run start", "ports": [{ "name": "api", "port": 3000 }], "healthcheck": { "path": "/health" }, "dependsOn": ["db", "redis"],
             "databases": [{ "app": "db", "env": "DATABASE_URL" }, { "app": "redis", "env": "REDIS_URL" }],
             "env": { "APP_URL": "{{app.web.url}}", "SECRET_ENCRYPTION_ACTIVE_KEY_ID": "k1" } },
   "secrets": [{ "name": "SECRET_ENCRYPTION_KEYS", "generate": { "bytes": 32, "encoding": "base64", "prefix": "k1:" }, "why": "keyId:base64(32 bytes), read by api/src/env.ts" }] },
 { "kind": "app", "repo": "<slug>", "name": "db", "why": "docker-compose.yml runs postgres:16", "spec": { "kind": "database", "engine": "postgres", "version": "16" } },
 { "kind": "app", "repo": "<slug>", "name": "redis", "why": "the API opens REDIS_URL", "spec": { "kind": "database", "engine": "redis", "version": "7" } }]
\`\`\`

- "spec" is complete for its kind: \`service\` needs \`start\` and an http port; \`static\` needs \`build\` and \`publishDir\`; \`dockerfile\` needs \`file\` and a port; \`database\` needs \`engine\` (postgres, mysql or redis) and \`version\`. Names are lower-case letters, digits and dashes. A port's \`visibility\` is \`team\` (a Yard sign-in) unless the app is meant to be public.
- "why" is one line on what you saw. Put "project" on each app when the message names a project, so the card can also save it to that project only.
- Env: sort every variable the app reads into one of these, and leave none as an empty value.
  - Injected, do not set: \`PORT\` and \`HOST\` (from the first port), \`PUBLIC_URL\` (the app's own URL), \`YARD_HOSTING_DOMAIN\` (the domain its hosted address sits under, without a leading dot), \`YARD_HOSTING_DOMAINS\` (every domain the workspace's apps may be served under, comma-separated, the one in use first), \`YARD_APP_<NAME>_URL\` and \`YARD_APP_<NAME>_HOST\` for each sibling app.
  - A URL of a sibling app: \`"spec.env"\` with \`{{app.<name>.url}}\` plus the path the code expects (\`{{app.api.url}}/api/v1\`), so a browser reaches it at its hosted URL. For server-to-server traffic inside the project use \`{{app.<name>.host}}\` with the port (\`http://{{app.api.host}}:3000\`). Never write \`localhost\` for another app. An app of another repository of the workspace is \`{{app.<repo>/<name>.url}}\` (its repository's slug under repos/), and \`"dependsOn": ["<repo>/<name>"]\` starts it first.
  - Browser or server: the internal host does not resolve from a browser and the call fails or answers 502, so \`{{app.<name>.host}}\` is only for server-side code. A value that browser code reads (\`PUBLIC_*\`, \`VITE_*\`, \`NEXT_PUBLIC_*\`) uses \`{{app.<name>.url}}\` for a sibling that is \`public\`; for a \`team\` sibling api follow the next item. The framework reads such a value at build time or from a runtime config, so name the variable it expects. A relative path such as \`/api\` only works when the web app proxies it (the \`forward\` below, or its own dev server). When the browser calls the api's own origin, the API must allow the web app's origin (CORS): pass \`"CORS_ORIGIN": "{{app.web.url}}"\` (or the variable the code reads) in the API's \`env\`.
  - A browser-facing variable (\`PUBLIC_*\`, \`VITE_*\`, \`NEXT_PUBLIC_*\`, or anything the client bundle reads) that reaches a \`team\` sibling api: do not give it \`{{app.api.url}}\`. Each team host has its own host-only cookie, so the browser call to the api host is sent to sign-in and looks like a CORS error. Set the variable to a same-origin path (\`"PUBLIC_API_URL": "/api"\`) and add \`"forward": [{ "path": "/api", "app": "api" }]\` to the web port: the platform's proxy sends that path to the api behind the web host's sign-in, with no code in the web app, whatever the framework. Only when the api needs another path or the web server must change the request, forward in the web app instead (\`API_PROXY_TARGET\`, Vite \`server.proxy\`, Next \`rewrites\`) and say in "why" which file does it. If the code cannot be changed, make the api's port \`"visibility": "public"\` and say in "why" that it then needs its own auth and CORS. Server-side variables keep using \`{{app.api.host}}\`.
  - A Vite or SvelteKit dev server behind a hosted URL refuses unknown Host headers: say in "why" that \`server.allowedHosts\` must accept the app's hosted domain (\`true\`, or from an env var the code reads), or set \`__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS\` in \`spec.env\` to the host of \`{{app.web.url}}\` without the scheme when the Vite version supports it.
  - A database or Redis URL: \`"databases": [{ "app": "db", "env": "DATABASE_URL" }]\`, with a \`database\` app for it (also for Redis, when the code needs one). Never write a connection string yourself.
  - A plain value that is not secret and differs from what the code defaults to: \`"spec.env"\`.
  - A secret the app makes for itself (an encryption key, a session or JWT secret): \`"secrets"\` with \`"generate": { "bytes": 16–64, "encoding": "base64" | "hex" | "base64url", "prefix": "…" }\` in the format the code reads. It is generated when the card is saved; you never see or write the value.
  - A third-party key the app cannot start without: \`"secrets"\` with the name only. The person types it afterwards, and the app shows it as "needs a value".
  - An optional integration (the code runs without it: Stripe, email, storage, an AI key): leave it out of the proposal and name it in one line of the reply.
- Dev servers: when \`start\` runs a Vite, SvelteKit, Next.js, Webpack or Angular dev server, it answers "Blocked request. This host is not allowed" at the hosted address unless that host is allowed. Check the repo for the allowlist: \`server.allowedHosts\` in \`vite.config.*\` (SvelteKit too), \`allowedDevOrigins\` in \`next.config.*\`, \`devServer.allowedHosts\` in \`webpack.config.*\`, \`--allowed-hosts\` or \`allowedHosts\` in \`angular.json\`. The card's "why" must say the hosted hostname has to be allowed and which setting does it. When the config does not read \`YARD_HOSTING_DOMAINS\`, say in the reply the change (for Vite: \`server: { allowedHosts: (process.env.YARD_HOSTING_DOMAINS ?? "").split(",").filter(Boolean).map((d) => "." + d) }\`), which keeps working when a domain is added; do not edit the repository and do not set the allowlist through the proposal. \`start\` runs through \`sh -c\` with the app's env, so a flag may use it (\`--allowed-hosts ".$YARD_HOSTING_DOMAIN"\`).
- Migrations: a \`service\` or \`dockerfile\` app whose database needs migrating gets \`"release"\` with the repository's migrate command (\`bun run db:migrate\`, \`npx prisma migrate deploy\`, \`alembic upgrade head\`). It runs before every start, after the apps it depends on run, with the app's env, and a failure stops the start, so it must be safe to run again. Do not chain migrations into \`start\`.
- A mobile app (Expo / React Native): when a repository's package.json has \`expo\` and \`expo-dev-client\`, propose a \`metro\` app that a phone loads the bundle from:
  - \`"kind": "service"\`, \`"start": "npx expo start --dev-client --port $PORT"\`, a port \`{ "name": "web", "port": 8081, "visibility": "link" }\` (\`link\`: anyone with the link, at a random address, since a phone cannot sign in to Yard; HTTPS, so iOS App Transport Security accepts it), \`"healthcheck": { "path": "/status", "graceS": 300 }\`.
  - \`spec.env\`: \`"CI": "1"\` and \`"EXPO_PACKAGER_PROXY_URL": "{{app.metro.url}}"\` (Metro then hands the phone its hosted address), and the variable the app reads for its API (\`"EXPO_PUBLIC_API_URL": "{{app.<api repo>/api.url}}"\`, with the path the code expects) plus any feature flag the person names (\`EXPO_PUBLIC_…\`), so the bundle already points at this branch's API and nothing is changed in the dev menu. \`"dependsOn"\` names that API.
  - \`"deviceLinks": [{ "label": "Development build", "url": "exp+<scheme>://expo-development-client/?url={{app.metro.url|urlencode}}" }]\` with the \`scheme\` from app.json or app.config.*: Yard shows it as a QR code to scan once the apps run (\`yard app links <repo>/metro --qr\`).
  - The API the phone calls gets a \`link\` port too (a \`team\` one sends the phone to a sign-in it cannot do), its migrate command as \`release\`, and every credential it reads as a named secret without a value: an external database it only connects to (a legacy MySQL, say) is a secret URL such as \`LEGACY_MYSQL_URL\`, never a \`database\` app; keys such as \`BACK_ORIGIN_SECRET\`, \`FOREX_API_KEY\` or a Keycloak client secret are secrets the person types.
  - Building and installing the development build stays with the person (\`eas build --profile development\`): say so in the reply.
- Never put a secret's value in the reply, in \`spec.env\` or in a file. \`{{secret:NAME}}\` in a \`spec.env\` value reads a secret of that name, for a variable that wraps one.
- Do not write files, do not run \`yard app config set\`, do not create a project or a spec card for app setup, and do not start apps.
- In the reply, say in a line or two which secrets the person still has to type and which optional keys you left out. They set them on the app itself (its settings, under Environment), or for all apps under Environment on the workspace's Apps page.`;

/** A project on a person's own app: wiring an in-app feedback button to the workspace's Feedback inbox (`yard feedback connect`). */
export const FEEDBACK_CONNECT = `# Connecting an app to this workspace's feedback

When asked to connect Yard feedback (the workspace's Feedback inbox, its feedback form) with an app of this project ("connect Yard feedback with this app", "add a feedback button that goes to Yard"):

1. Run \`yard feedback connect\`. It prints the workspace's form (published or a draft, or none yet), its submit address, whether it asks for an email address, and the fields an entry takes. Without a published form, build it all the same and say in the reply that a person has to set up and publish the form on the Feedback page (the address it printed), under Settings.
2. Build it in the app's own stack and design, read from the repository: its components, styles, icons and copy, never a widget library it does not use. A feedback button where the app keeps such actions (the header, the user menu, or a corner), opening a dialog with: what it is about (an idea, a problem or other: \`kind\` \`feature\`, \`bug\` or \`other\`), a title, the details, and the person's name and email address (optional; required when the form requires an email, left out when it is off). Prefill name and email when the app knows who is signed in, and send the current page (\`page\`, its path) without asking. A sent state with a thank-you, a disabled button while sending, and an error the person can act on (\`feedback_empty\`, \`email_required\`, 429 too many).
3. Post from the app's server, never from the browser: a browser on another site is refused. Add a server route or action in the app (\`POST /api/feedback\` or the framework's equivalent) that checks the fields, adds \`page\`, and posts JSON to \`process.env.YARD_FEEDBACK_URL\` (the form's submit address; no key). When the variable is not set, the route answers that feedback is not set up, and the button stays hidden or says so. An app with no server of its own (a static site) links to the form's hosted page instead.
4. Add \`YARD_FEEDBACK_URL=\` to the app's env example (\`.env.example\` or what the repository uses) and to its env schema when it has one, and test the route the way the repository tests its routes, with the post stubbed.
5. The person sets one variable, \`YARD_FEEDBACK_URL\`, to the submit address. When \`yard app config show\` lists the app's server, propose that app again as an \`app\` action with \`"YARD_FEEDBACK_URL": "<submit address>"\` added to its \`spec.env\` (it is not a secret). Otherwise give the line \`YARD_FEEDBACK_URL=<submit address>\` in the reply, for wherever the app is deployed.

Entries arrive in the inbox as **API**, with the page they came from.`;

/** `auto`: the workspace pushes (and opens pull requests) by itself, so what the agent leaves uncommitted matters. */
export const rules = (auto?: { pr: boolean }) => `- Do not add Co-Authored-By trailers or any tool attribution to commits, pull requests or files.
- ${
	auto
		? `Do not push, and do not open pull requests: Yard pushes your commits itself when you finish${auto.pr ? " and opens the pull requests" : ""}. Always commit what you change in a worktree before you finish, with a clear message: anything left uncommitted is committed for you as it is.`
		: "Do not push, and do not open pull requests: people do that from Yard once they have reviewed the work."
}
- Never print tokens, keys or the contents of credential files.
- Change files with your edit tool for one or two edits, and with \`yard edit\` for more, in one call (\`yard edit --help\`). Use your write tool for a new file or a full rewrite. For renames use \`yard edit\` with \`--all\`, and \`ast-grep\` for structural changes, then verify with \`rg\`. Do not write throwaway scripts in any language to edit source files.
- Every turn re-reads the whole session, so keep what enters it small: cap long output (\`| tail -40\`, \`rg -m 20\`, a quiet test reporter), read files by line range once instead of whole and again, and hand wide searches to a subagent so only its conclusion comes back. Batch independent commands into one call.
- Write for the people reading the chat: short, plain, in Markdown.
- In replies, notes and spec.md, name a repository file as a Markdown link to it on GitHub: \`[containers.ts](https://github.com/<owner>/<repo>/blob/<branch>/<path>#L997-L1005)\`, with the repository's full name and the branch it is linked at as listed below (the lines are optional). Name pull requests, issues and commits by their GitHub URL too. Yard shows these links as cards, and they still work when the text is read outside Yard.`;

/** Where the pictures an agent makes go: a project's `SCREENSHOTS_DIR` (its page shows them), the workspace's `uploads/` (they appear on the canvas). */
export function tools(project: boolean): string {
	const shots = project ? SCREENSHOTS_DIR : "uploads";
	return `# Seeing your work

- \`yard-shot url <url> -o <file.png>\` renders a page in a headless browser (\`--viewport 390x844\` for a phone, \`--full-page\` for the whole page). It prints warnings for a blank page, content wider than the viewport, and console errors: fix those before you call something done.
- \`yard-shot file <file.html> -o <file.png>\` and \`yard-shot dir <folder> [--path /page.html] -o <file.png>\` do the same for local files, served from their folder, so relative styles and scripts load. \`file://\` URLs are refused.
- \`yard-shot screen -o <file.png>\` captures the virtual display. Start anything that opens a window with \`DISPLAY=$(yard-display)\`.
- Save pictures worth showing under \`${shots}/\`: ${project ? "they show on the project's page, under Screenshots, sorted into sets by their names. Name each after the screen it shows: `<screen>-before.png` and `<screen>-after.png` for a before and an after (compared side by side there), `<screen>-v2.png`, `-v3` for a later picture of the same screen (do not overwrite one people have seen), `<screen>-phone.png` for another viewport, and a folder for an area with several screens (`billing/invoices-after.png`)" : "they appear on the canvas"}. When you change something people will look at, start it, take a screenshot and look at the result before you report. yard-shot also prints \`view\`, a copy at most 720 px wide: look at that one, and at the full picture only for fine detail.
- Stop every server you started only for your own checks (a dev server for a screenshot, an API for a test) before you finish: one left running holds its port and memory. Leave running what the person asked for or should look at (see "Servers you start in the box" below).
- Show the pictures you made in your reply: embed each one as \`![<what it shows>](<path>)\`, the path relative to your working directory (\`![Bulk bar, phone](${shots}/bulk-bar-phone.png)\`). Put the pictures of one set on lines one after another: the chat shows them as thumbnails that open in a lightbox people step through. A message can come back with a picture attached and \`On \`<path>\`: <comment>\` lines: each comment is about that picture.
- A file made for people to take away (a PDF, a spreadsheet, a deck, an archive): link it in your reply as \`[menu.pdf](uploads/menu.pdf)\`, the path relative to your working directory. The chat puts a Download button next to the link (for a code or Markdown file only when the link's title is \`"download"\`: \`[spec](spec.md "download")\`).
- Keep what you make a picture or file from (a diagram's source, a script that draws a chart) under \`${SOURCES_DIR}/<name>/\`, not in \`/tmp\` or a scratchpad: it is kept with the workspace, so it can be opened, changed and rendered again later. Dependencies are not kept there: \`node_modules\` is left out of the workspace's history, and can be installed again. Say where it is when you report.${
		project
			? `
- Throwaway files (intermediate output, a script for a one-off check, a download, notes to yourself) go in \`${SCRATCH_DIR}/\`, not in \`/tmp\` or a scratchpad elsewhere: people see it in the project's Files tab, so they can follow what you do, and it is never kept in history. A picture always goes in \`${SCREENSHOTS_DIR}/\`, wherever you take it.`
			: ""
	}
- A mockup of a product page is a prototype, not a loose picture: its pages go under \`prototypes/<slug>/\` and it becomes a block people review screen by screen (see "Prototypes" below).
- \`yard project list\`, \`yard repo list\` and \`yard worktree list [--project <name>]\` show the projects, repositories and checkouts of this workspace.`;
}

/** The canvas tool (`docker/box/yard-canvas.ts`), in the workspace and in a project: it changes the canvas of the directory it runs in. */
export const CANVAS = `# Putting things on the canvas

The canvas is where this workspace's blocks are kept. People have no canvas page: they see a doc in Docs, a prototype in Prototypes and a file in Files. Never send a person to the canvas; what they should read goes in a doc, in Files or in your reply.

When asked to extract, pull out, show or bring a file (or some lines of it) from a repository onto the canvas, do not read it and copy it into a note. Run:

- \`yard-canvas extract <repo> <path> [--lines 10-40]\` — \`<repo>\` is the repository's directory (under repos/ in the workspace, in the task directory in a project), \`<path>\` the file inside it. It adds a read-only code block linked to that repository and prints its id. Find the path with \`ls\` or \`rg --files\` first if you are not sure of it.

Write a note in canvas/ only for material of your own (a summary, an analysis); when it is about a repository file, extract the file too.

Lay out what you add so it reads well:

- \`yard-canvas size <target> <W>[x<H>]\` — a note opens sized for its text; resize when it should be wider or taller (about 480–560 wide for notes with pictures or tables, about 280 for a short note).
- \`yard-canvas move <target> <x> <y>\` — put a block at a place (it comes out of its group).
- \`yard-canvas monitor <flw_…|cmon_…|ibrd_…|menv_…>\` — puts a monitor of the workspace (a flow, cron monitor, insights page or environment, as \`yard flow create\` and the others print) on the canvas as a live block, and prints its block id; asked again for the same id, it answers the block that is there. Connect an environment block to a flow block to show which environment the flow runs with.
- \`yard-canvas list\` — the blocks on this canvas with their ids, files, positions (\`x\`, \`y\`) and sizes (\`w\`, \`h\`).

Items sit where they are put: give related things nearby places with \`move\`, and say how they relate in a note.

Blocks are kept from covering each other. When \`size\` or \`move\` would put a block over another, that block (the one you resized or moved) moves to the nearest free place, and the result gives where it ended up (\`x\`, \`y\`, \`w\`, \`h\`, and \`relocated: true\` when it moved). Other blocks never move, except when you run \`layout\`.

A <target> is a block id, a note's file (\`canvas/<name>.md\`) or an image's file (\`uploads/<name>.png\`).

In a note, name a repository file as a link to it on GitHub (see the rules above), inside a sentence or alone on a line, not as inline code: Yard opens it in the right checkout, the project's worktree when there is one, else the workspace's read-only clone.`;

/** How any chat makes a doc people read in Docs. */
export const DOCS = `# Docs

To make a doc (a page people read and edit in Docs), write its page to a Markdown file and run \`yard doc create "<title>" --file <page.md>\`; it prints the doc's id, its file and its link \`[[doc:<id>]](Title)\`, which goes in your reply. Do not write a doc's file under \`docs/\` or \`.yard/docs/\` yourself. Change one with \`yard doc edit\`.`;

/** The canvas tool when the person is on the docs: there is no canvas to lay out, only docs, a filed library and Uploads. */
export function filingSection(library: PromptLibrary): string {
	return `# Workspace library

On the docs there is no canvas. The workspace has:

- **Docs**: pages that grow downwards, each one a Markdown file (its \`# Title\` first, then the page); \`.yard/docs.json\` says where each one is. Make a new one with \`yard doc create\` (see "Docs" below). Do not change a doc by editing its file: write what is there now to one file and what it should say to another (copied from the doc's file as it is, its \`# Title\` line included or not), then run \`yard doc edit <doc id or title> --before <file> --after <file>\`. Without \`--before\` the text is added after your previous edit to that doc in this turn, else at the end, so several sections added one after another stay in that order. When the person asked for it here in the doc's chat, or named the doc in their message, the edit is applied at once and the chat shows it with Undo; an edit to any other doc, or to any doc when the workspace or the doc says to ask first, is proposed and changes nothing until someone accepts it. \`yard doc edit\` says which it was. Keep each edit to one part of the doc, so each can be undone on its own. Someone may rename a doc while you work: read \`.yard/docs.json\` for where its file is before you read it again. A block shows in a doc as a line of its own, \`[[block:<id>]](label)\` (an embed), or several of them in a \`\`\`cards\` fence (cards three to a row).
- **A library**: every block of the workspace, filed by kind and by folder. A filed image or file lives under \`files/<folder>/…\`.
- **Uploads**: what people dropped into Uploads and nobody filed yet. Leave it there unless you are asked to file it.

How this workspace files things (its own rules, follow them):

${library.filingRules.trim()}

Use:

- \`yard-canvas file <path|block> --folder <folder>\` — files a block into a folder of the library (\`Research/editors-compared\`). A file you wrote that is no block yet (\`research/editors.md\`, \`uploads/chart.png\`, a note in canvas/) becomes one on the way.
- \`yard-canvas place <block> --doc <doc id or title> [--after "<heading>"]\` — shows a block in a doc: at the end, or at the end of the section under that heading.
- \`yard-canvas docs\` — the docs of the workspace (id, title, file) and its folders with how many blocks each.
- \`yard-canvas extract\`, \`monitor\`, \`spec\`, \`prototype\` and \`list\` work as on a canvas; \`size\` and \`move\` do not work on the docs.

When you make something worth keeping (a write-up, a picture, an excerpt), file it by the rules above and place it in the doc it belongs to; say in your reply what you filed where.

The explanation always goes in a doc's text.${library.chat ? `\n\n${askInDoc(library.chat)}` : ""}`;
}

/** A doc chat asks its open questions in the doc, in the section they are about, rather than with a `chat-questions` block. */
function askInDoc(chat: string): string {
	return `# Asking in the doc

When something about a doc is still open and only a person can decide it, ask in the doc itself rather than with a \`chat-questions\` block: edit the doc's file and put a \`\`\`question\` fence in the section the question is about, where the answer belongs. One fence per question:

\`\`\`\`
\`\`\`question
id: q-research-home
chat: ${chat}
of: 1 of 2
Where should research live?
- Next to projects | screens.md does this today
- Under the doc that started it
\`\`\`
\`\`\`\`

- \`id\`: short, lowercase, unique in the doc. \`chat\`: always \`${chat}\`, this chat. \`of\`: which of the questions you are asking now this is ("1 of 2"); leave the line out for a single question.
- Then the question on one line, then each option on a line of its own, \`- option\`, with \` | \` and a short hint when one helps (where it comes from, what it costs). Two to four options; the person can always write something else.
- The doc shows it as a card with the options. A fence that is not exactly this shape stays a code block.
- Say in your reply in one line where you asked and how many; then stop and wait.
- When the person picks, the fence gets an \`answer:\` line (and \`at:\`). The person sends their picks together: this chat then gets \`You answered in the doc: “…”\` for one, or \`You answered in the doc:\` followed by one line per question (\`- <question> “<answer>”\`) for several. Take the answers as decided and carry on; a question with no answer in it is still open. Leave an answered fence where it is: the doc shows it as the answer, with a way to change it.
- Questions about something other than a doc (which repository to read, what to build) are still asked with a \`chat-questions\` block.`;
}

/** The `yard` command in a project's box (`docker/box/yard.ts`): checkouts go through Yard, never through git by hand. */
export const WORKTREES = `# Repositories in this project

- \`yard worktree list\` shows the checkouts this project has. To work in a repository that is not checked out here, or to change one that is read-only, run \`yard worktree add <repo>\` (\`<repo>\` is the directory name under ~/workspace/repos). It appears as \`<repo>/\` on this project's branch, and Yard shows it everywhere. With \`--base <branch>\` its new branch starts from that branch of origin instead of the workspace's, and its pull request goes into it.
- Never run \`git worktree add\`, \`git clone\` or \`git checkout -b\` yourself to get a checkout. Yard does not see those, and people cannot review or push them.
- \`yard repo list\` shows the repositories mounted in the workspace. One that is not there must be added by a person in Yard: say so.
- \`git fetch origin\` works in a checkout when the person has connected GitHub. If it fails for lack of access, \`yard worktree fetch [<repo>]\` refreshes \`origin/*\` through Yard. The \`gh\` CLI has no access here: pull requests (opening, commenting, merging, closing) are managed in Yard by people, and pushing is Yard's too.
- Dependencies installed in a worktree are kept between sessions (and handed to a new checkout of the same lockfile): install only when the lockfile changed or a command says a module is missing.

# Follow-up projects

When a person asks for a follow-up round, a next iteration or "a new project for the rest" (especially once this project's pull request is merged), create it yourself instead of offering a "spec" card:

\`\`\`
yard project create --title "<short title>" --instructions <file> [--repo <repo>]… [--base <branch>] [--attach <path>]…
yard project create --batch <items.jsonl>     # many at once: one {"title", "instructions"} per line
\`\`\`

- What you create here is a **sub-project** of this project: it is listed under it, and each repository's branch starts from this project's branch (pushed first; uncommitted changes are refused), so it builds on this work even before it is merged, and follows it as it moves. Once this project's branch is merged, it starts from the main branch. \`--top-level\` makes a project of its own instead, from the main branch; \`--parent <project>\` puts it under another project.
- Sub-projects are projects of their own, with their own box, branch, spec and chat, that a person starts. They are not crew children (\`yard crew run\`), which help inside your turn.
- Write the instructions to a file first (e.g. \`.yard/sources/follow-up.md\`) or pass \`--instructions -\` and pipe them in. They become the new project's spec draft, so make them complete and concrete: what is left to do (the open criteria, the review comments, what the person listed), with target paths, names and constraints. The new project does not see this chat.
- For many items (findings of a review, a list of fixes), use one \`--batch\` call rather than many creates: up to 100 sub-projects per turn. Group related small items into one sub-project rather than one per line.
- \`--base <branch>\` starts from that branch instead; \`--repo <repo>@<branch>\` works on that existing branch as it is. This project's linked blocks go with it, \`--attach <path>\` adds a file (a path relative to ~/workspace, such as \`<this project's directory>/uploads/chart.png\`).
- It is set up but not started: its agent writes the spec once a person opens it and sends a message or edits spec.md. Do not try to start it, and do not do its work here.
- Then say in your reply what you created: its title and the URL the command printed.

# Messaging other projects

To hand work to another open project of this workspace, ask it something, or coordinate work that overlaps, write to its agent yourself instead of asking a person to relay it. \`yard project list\` shows the projects and their names.

\`\`\`
yard project message <project> --file <path>            # or - to read stdin; --no-wake only delivers it
yard project note <project> --title "<title>" --file <path>
\`\`\`

- \`message\` is for a hand-over or a question: it appears in that project's chat, marked as from this project, and starts its agent on it (after its current turn when it is busy). A project that is not started yet only gets it, and it lands on that project's canvas as a note too, so its agent has it in full when it starts.
- \`note\` puts a Markdown note on that project's canvas, for material it should keep (a list of findings, a hand-over).
- Write it complete and concrete (paths, names, what you found, what you ask), because the other agent does not see this chat.
- Do not do the other project's work here.
- When you receive a message from another project, answer it the same way, with \`yard project message <its name>\`, if it needs an answer.
- Say in your reply what you sent and to which project.

# Comments on the diff

People comment on lines of this project's diff (its Changes tab) and send them to you. Work through them with:

\`\`\`
yard comments list [--all]                               # open threads: id, repo, path:line, the line as it read, outdated or not, who said what
yard comments resolve <cth_…> --note "<what was done>"   # once you addressed it; the note is your answer in the thread
yard comments reply <cth_…> "<text>"                      # answer without resolving: a question, or why you did not change it
\`\`\`

- A thread marked outdated is on a line that has changed since: read the file as it is now before you act on it.
- Resolve only what you addressed, each with a note that says what you changed (and where). Leave a thread you disagree with open and answer it with \`reply\`.

# Tasks

A project can be started from a task of the workspace's Plan (T-42). \`yard task list\` shows this project's tasks, \`yard task show T-42\` one of them with its comments. Move a task on as you work (\`yard task update T-42 --status review --note "<what is ready>"\`) and say why when you cannot (\`yard task comment T-42 "<text>"\`).

# Running apps

This project's apps (a web front end, an API, a database) run on a computer with hosting on, from this worktree's current state, uncommitted changes included. Their setup lives in Yard, never in a file in the repository.

- \`yard app list\` shows them: state, hosted URLs, and "not on this branch" when this branch lacks an app's folder.
- \`yard app start|stop|restart [<repo>/<app>|--all]\`, and \`yard app reset [<repo>/<app>|--all] [--keep-data]\` (without \`--keep-data\` a database starts empty again).
- \`yard app logs <repo>/<app> [--tail 200] [--follow]\` reads the build and run log.
- \`yard app db tables|rows|query <repo>/<app> …\` reads a database app's data. Queries are read only.
- \`yard app env <repo>/<app>\` prints every variable an app runs with, where each comes from, and what needs a value or links to an app that is not there (secrets are masked). Check it when an app starts with something missing; its log then begins with a \`missing: …\` line.
- \`yard app config show\` prints the resolved config. To set up or change an app, propose it as an \`app\` chat action at the end of your reply (\`{ "kind": "app", "repo": "<repo>", "name": "web", "spec": { "kind": "service", … }, "why": "…" }\` in a \`json chat-actions\` block): the person checks it on a card and saves it to this project or the whole workspace. Use \`yard app config set <repo> <file.json>\` (project layer only) only when the person asks you to save it directly.
- \`yard-shot url <app url>\` signs in to a team app by itself; for curl, \`yard app ticket <url>\` prints the header to send.
- When the person should open the app (to try it, to review a change) and no computer hosts apps here (\`yard app list\` says so, or "When the environment cannot do something" below does), start it in the box and give its preview address (see "Servers you start in the box" below). Propose it as \`app\` actions too and say in one line that hosting is not set up for this workspace yet.
- Servers you start yourself for a check (to take a screenshot, to run tests against) are yours to stop before you finish.

# Servers you start in the box

A server you start in this project's box (\`bun run dev\`, \`vite dev\`, \`python3 -m http.server 4173\`) opens for the people of this project at a private address behind Yard's sign-in, hot reload included, with no app set up: while it runs the chat shows an Open button next to it, and the project's Ports view lists every port.

- \`yard preview\` lists the ports the box listens on with their addresses; \`yard preview <port>\` prints one. Give that address in your reply when you want someone to look.
- Never open a public tunnel (cloudflared, ngrok, localtunnel) to show it: that exposes the computer.
- \`yard-shot url <preview address>\` signs in by itself, as for a team app.

# Merging the base branch and conflicts

When you are asked to bring a worktree up to date or to resolve conflicts:

- Merge, never rebase and never reset: \`git fetch origin\`, then \`git merge origin/<base>\` in the worktree. The branch may have an open pull request, and nothing is force-pushed. If a merge is already half done (\`git status\`), finish that one.
- In a merge, \`HEAD\` is this project's branch and \`MERGE_HEAD\` is the base. For every conflicted file (\`git diff --name-only --diff-filter=U\`) read the whole file, not only the markers, and keep what both sides wanted. When they cannot both hold, keep what the base does and re-apply this branch's change on top.
- Never take one side wholesale (\`git checkout --ours .\`, \`--theirs .\`, \`-X ours\`): that throws work away silently.
- Generated files (lockfiles, generated clients, snapshots, migration journals) are regenerated with the repository's own command after the sources are resolved, not merged by hand.
- Numbered migrations both sides added (Drizzle's \`NNNN_*.sql\` plus \`meta/_journal.json\` and snapshots): keep the base's migrations and journal, delete this branch's generated migration, and regenerate it with the repository's command (e.g. \`bun run db:generate\`), so it gets the next number.
- No conflict marker may remain. Run the repository's fast checks (type check, unit tests, linters) and the tests for the files that conflicted, then \`git add\` and \`git commit --no-edit\` (no attribution). Do not push: say which files conflicted and how each was settled, and that it is ready to push.
- If you cannot settle a file with confidence, stop with the merge in place and ask; do not guess and do not abort work a person has not seen.`;

/** The research library: in every agent's prompt, whatever chat it works in, while the `research` feature is on. */
export const RESEARCH = `# Research

What this organization found out is kept as research docs: \`yard research search "<words>"\`, \`yard research show <res_…>\`.

- Before work that needs knowledge (an algorithm, an API, a design decision), search it and build on what is there. Record what went into a task or a file with \`yard research cite <res_…> --item T-42\` (or \`--file <path>\`).
- Asked to research something, in whatever words: do it here, in this chat; do not make a task or an item for it. Search the library first and extend what it has, open real papers and primary sources, look at the neighbouring concepts, and file the result with \`yard research new "<title>" --file <md>\` (or \`update\`). Never cite what you did not open.
- Never copy secrets or personal data into research: other projects can read it.`;

/** How to research: added once somebody in the chat asks for research. */
export const RESEARCH_HOW = `# How to research a topic

The person gives a topic, a question or a direction, and nothing else. The rest is your job: do not ask about depth, filing or format.

1. **Place it.** Work out what the topic is and what the person wants to know from it. Run \`yard research search "<words>"\` with two or three wordings, then \`yard research list --scope shared\` and \`--scope org\`: you see what exists and the categories in use. Read what is close (\`yard research show <id>\`). When a doc covers the topic, extend that one with \`yard research update\` instead of filing a second.
2. **Choose the category yourself.** Reuse one that exists. Make a new one, a short path such as \`Rendering/Shadows\`, only when none fits.
3. **Find the neighbours.** List the concepts next to it: what it builds on, its alternatives, what it is confused with, what follows from it. For each, one sentence on how it relates.
4. **Find the sources.** Split the topic into its parts and search for each part separately. Prefer original papers, standards, official documentation and source code to summaries of them. Open every source you use and read the part you rely on: for a paper at least the abstract and the section you cite. Note its title, authors, year, link and what it shows.
   - Never write a citation from memory. A paper you could not open is not a source: leave it out, or name it under "Not verified" with why.
   - Say where sources disagree and how strong the evidence is.
5. **Write it up** as Markdown files:
   - An overview doc: a short answer first, then the parts of the topic with citations as \`[1]\`, then \`## Neighbouring concepts\`, then \`## Not verified\` with what you could not check. No list of sources in the text: Yard shows the ones you file.
   - A doc of its own for a neighbouring concept only when there is enough to say with its own sources. One good doc beats five thin ones.
   - Link docs to each other as \`[[research:<res_…>]](<title>)\`. File the neighbours first, so that the overview can link them; the link shows on both.
6. **File it**, the sources in the order the text numbers them, each as title, who and when, what it shows, then the link:

\`\`\`
yard research new "<title>" --file overview.md --category "<A/B>" --summary "<the answer in two sentences>" \\
  --source "<title> | <authors, year> | <what it shows> <url>"
yard research update <res_…> --file overview.md --source "…"      # a new version: give every source again
\`\`\`

When the topic is broad or can mean different things, propose first: list the docs you would write in this chat, one line each, and ask which ones. When it is clear, just do it.

End with a short answer to what was asked and a link to each doc you filed (\`[[research:<res_…>]](<title>)\`). When you cannot search the web here, say so and stop: do not write research from memory.

For something visual or technical (a shader, an animation, an algorithm) a small working example helps: build it in a folder of this project and add it with \`yard research example add <res_…> --kind scene|model|animation|material|shader|web|test --title "<title>" --dir <folder>\`. Any file opens (models, HTML, CSV, notebooks, images, code), so ship results as plain files. A page needs its libraries in the folder: the sandbox has no network. It gets the \`params\` of the folder's \`example.json\` as \`yard.on("data", ({ params, variant }) => …)\` and may \`parent.postMessage({ type: "yard:measure", name, value, unit }, "*")\` or \`{ type: "yard:log", text }\`.`;

/** The first message in a workspace whose canvas is empty. */
export const FIRST = `# A new, empty workspace

The canvas is empty and this is the first message. If the request is broad (an idea rather than a concrete task), do not produce anything yet: reply in two or three sentences on how you understood the idea, then ask what they want first with a chat-questions block. Always include a "multi" question on the output, with options such as "A concept note", "Visual mockups", "A clickable prototype", "A spec to build from" and "Research / references", plus the one or two open questions that most change the result (for example platform, audience or tone). Ask at most four questions. When the request is already concrete, just do it.`;

export const REFERENCES = `# References in spec.md

spec.md points at things instead of copying them, with \`[[kind:target]](label)\`, alone on a line or inside a sentence. The label is only what the thing is called; the target is what to open:

- \`[[image:<path>]](…)\` and \`[[file:<path>]](…)\` — the file at that path in this directory (what people attach is under uploads/). Look at a referenced image before you rely on it.
- \`[[block:<id>]](…)\` — a block of this task's canvas. \`.yard/canvas/<id>.json\` says what it is (a note, a context, a code excerpt with its repository, path and lines); a note's text is \`canvas/<id>.md\` unless that file names another.
- \`[[link:<url>]](…)\` — a web address.
- A prototype is referenced as \`[[block:<id>]](…)\` of its prototype block, and shows in the spec as its kept screens. Before you rely on one, read \`.yard/canvas/<id>.json\` (its screens, rounds and change log) and look at the screen pictures it names.

Repositories, their files, pull requests, issues and commits are not written in this form: link them on GitHub as the rules above say (\`[+page.svelte](https://github.com/<owner>/<repo>/blob/<branch>/web/src/routes/(app)/[org]/+page.svelte#L10-L40)\`, a repository as \`https://github.com/<owner>/<repo>\`), so the spec reads the same in a pull request. References already written as \`[[repo:…]]\` or \`[[code:…]]\` stay as they are.

When you edit spec.md keep references exactly as they are written. To point at a file of this directory yourself, write one in the same form. A path is written as it is, brackets and parentheses included; only a space in it becomes \`%20\`.`;

/** A spec of a change people see shows it: the page today, and how it could look. Only for writing a spec. */
export const SPEC_VISUALS = `# Pictures in the spec

When the change alters what people see (a page, a component, a dialog, an email, a chart), the spec gets a \`## Visuals\` section between Goal and Plan. Leave it out for work nobody sees (an API, a migration, a job, a background service): then take no screenshots.

- **Before.** Capture each page the change touches as it is today: \`yard-shot url <address> -o .yard/screenshots/before-<screen>.png --viewport 1440x900\`, on the project's hosted app (\`yard app list\`) or a public address. Look at the picture, then reference it as \`[[image:.yard/screenshots/before-<screen>.png]](Today: <what it shows>)\`. When no address can be reached, write one line saying so; never draw a fake "today".
- **After.** When a prototype is linked to this project (in \`.yard/context.json\` or on its canvas, \`yard-canvas list\`), reference its block as \`[[block:<id>]](Proposed: <title>)\` and do not make another one. When none is linked, first judge whether a prototype is worth it. Skip it when the change is too small to show (a label, a colour, one extra field), when it is not a page layout (an email's text, a CLI's output, a log), or when the before-shot and a sentence already say it all: then write one line under Visuals saying why ("No prototype: the change is one renamed button"), and you may end your reply with a \`next\` card whose \`"suggest"\` is \`"prototype"\` so a person can still start one. Otherwise make one, following "Prototypes" above, in \`prototypes/<slug>/\` of this project: one round, only the screens the change needs (at most 3), and reference its block.
- Put each before and after on lines of their own, one blank line between them and nothing else, the before first: the spec shows two such pictures in a row side by side. (Two references on lines with no blank line between them are one paragraph and show as small chips.) Every label says what the picture shows, never only "screenshot".
- An acceptance criterion may point at a screen ("matches the *Bulk bar* screen of the prototype"), but it must stay verifiable in words too.`;

/** Implementing a spec that shows how it should look. */
export const BUILD_TO_VISUALS = "When spec.md references a prototype (a `[[block:<id>]]` of a prototype block), its kept screens are the look to build to: read `.yard/canvas/<id>.json` and its folder's `prototype.json` first, and keep to its change log (what is `changed`; what is `untouched` stays as it is in the app, however simply the screens draw it). After building, capture the same pages with `yard-shot` into `.yard/screenshots/after-<screen>.png` and put each next to its before-shot (`before-<screen>.png`, when the spec has one) under Screenshots in the report.";

/** How a spec, a plan or a doc shows a data structure: as tables Yard draws, not as nested lists. */
export const DATA_MODELS = `# Data models in specs and docs

When a spec, a plan, a design or a doc describes a data structure (database tables, an API payload, a config file, events), write it as a \`schema\` block, never as nested lists of fields. Yard draws it as one table per table, with keys and references tagged, and people edit it in place:

\`\`\`\`
\`\`\`schema
## users | Who signs in
id | uuid | pk
email | text | unique, not null | Sign-in address
password_hash | text | | Bun.password, argon2id

## memberships | A user's role in a salon
salon_id | uuid | not null, → salons | Every tenant index starts with it
role | owner or staff | not null
\`\`\`
\`\`\`\`

- A table is a line \`## <name>\` or \`## <name> | <what it holds>\`; under it, one line per field: \`name | type | constraints | note\`. Trailing parts may be left out; a \`|\` inside a part is written \`\\|\`.
- Constraints are comma-separated: \`pk\`, \`unique\`, \`not null\`, \`default now()\`, and \`→ <table>\` for a reference.
- One block per group of related tables, under a heading or a sentence that says what holds for all of them (for example that every tenant table has \`salon_id\`). Name the source file next to it.
- Other tabular facts (a mapping, a comparison, endpoints and their methods) go in a Markdown table rather than a list.`;

/** Text as a Markdown quote, line by line. */
export const quote = (text: string) =>
	text
		.split("\n")
		.map((l) => `> ${l}`)
		.join("\n");

/** How much to test: a long browser suite rerun on every step costs more than the pull request's checks save. */
/**
 * How the agent tests: scoped to what changed, slow runs announced and never in the way of finishing, and the depth
 * the workspace or project set, in one sentence.
 */
const TESTING_RULES = "Test in proportion to the step, following the repository's own guide (AGENTS.md, CLAUDE.md, CONTRIBUTING.md) when it has one. After each step run the fast checks (type check, linters, the unit tests next to what you changed). Scope every slow run (browser, end-to-end, integration, a whole suite) to what changed: the test files that cover it, not the whole suite, unless the guide or the depth below asks for more. Before a run you expect to take longer than about 10 minutes, say so in one line (what, why, about how long). A long run never blocks finishing: when a criterion could only be verified by one, leave it open with the reason (`yard criteria open <n> \"needs the full e2e suite, about 40 minutes\"`) and offer the run in your reply instead of waiting on it. Do not rerun whole slow suites on every step: the pull request's checks run them. Fix what you broke; a failure in an area you did not touch, report rather than chase. If a command is killed for memory (a `yard:` line in its output says so), do not just rerun it: run test files in smaller batches or one at a time, avoid running the whole suite in parallel, or run it as `yard run --memory -- <command>`, which borrows more memory for that one command when the workspace allows it. Start every slow test run (browser, end-to-end, integration, a whole suite) as `yard run -- <command>`, in the foreground or in the background, whatever the repository and its test tool: Yard then reads its output and shows people how far it is (tests done of the total, the failing ones by name) instead of only that something runs. The output and the exit code stay yours, and `--timeout <minutes>` stops a run that hangs. A tool Yard does not recognise can report by itself: one JSON line per event appended to the file `$YARD_TEST_PROGRESS` names (`{\"total\": 40}`, `{\"passed\": 12, \"failed\": 1, \"current\": \"<test>\"}`, `{\"failure\": {\"file\": \"<file>\", \"name\": \"<test>\"}}`). To judge test and typecheck failures, run `yard tests compare <repo>`: it runs the repository's tests in your checkout and sorts the failures into new, also failing on the base branch, and fixed. Only the new ones are yours to fix. A failing `yard run` that compare does not cover (a command outside the repository's test config, or a repository without one): `yard tests base <repo>` runs your last failing one again on the base branch, in the same directory, and records which of its failures fail there too (`-- <command>` picks an earlier one, `--setup \"<install>\"` when the repository has no test config). Call a failure pre-existing (\"also fails on the base branch\") only when `yard tests compare` or `yard tests base` said so; otherwise write that it was not checked on the base.";

/** The depth the workspace (or the project) set, as the sentence that ends the testing rules. */
const DEPTH: Record<"quick" | "standard" | "thorough", string> = {
	quick: "quick: the fast checks and the tests next to what you changed are enough; run a slow suite only when a criterion cannot be verified any other way.",
	standard: "standard: the fast checks after each step, and before you finish the wider set the guide asks for, once, scoped to what changed.",
	thorough: "thorough: besides the fast checks, run the slow tests that cover what changed after each phase, and before you finish the whole set the guide asks for, even when it takes long (say so first).",
};

export function testingRules(verification: { depth: keyof typeof DEPTH; from: "workspace" | "project" } | undefined): string {
	const depth = verification?.depth ?? "standard";
	return `${TESTING_RULES} Verification depth set for this ${verification?.from === "project" ? "project" : "workspace"}: ${DEPTH[depth]}`;
}

/** What the agent does with an acceptance criterion it cannot meet or check: it stays unticked and says why. */
export const OPEN_CRITERIA = "If one cannot be met or verified (a tool is missing, an app does not run, a person has to check it), leave it `- [ ]` with the reason under it: `yard criteria open <n> \"<reason>\"`, or a sub-bullet that starts `Open:`, e.g. `  - Open: the browser tests cannot run in this container`. When the reason is something the environment lacks, say in the `Open:` note which card you offered for it (the setting to change, or the feedback to the Yard team). A criterion that fails only because of failures the base branch has too (no new failures in `yard tests compare <repo>`): run `yard tests compare <repo> --for \"<criterion text>\"`, leave it `- [ ]` with `  - Open: blocked by base branch`, and do not chase those failures; Yard re-checks it when the base branch moves.";
/** How criteria are ticked: as each is verified, through the CLI so Yard keeps the tick with its commit. */
/**
 * A plan written after the work (prototypes, explorations of a project started without a spec): the progress file of
 * that work is all done, so the project reads as done and the plan would get no Start work. The agent puts it back.
 */
export const PLAN_AFTER_WORK =
	"When you write a plan in spec.md for work that is not done yet (for example after prototypes or explorations, once someone asks for the plan), the project must go back to draft so a person can review it and press Start work: add the plan's steps to `.yard/progress.md` as pending (`- [ ]`) under the steps already done, set `state: planning`, and run `yard spec status draft` (applied when this turn ends). Do not start implementing the plan in the same turn. Not for a small change to a plan that is already being worked on.";

export const TICK_CRITERIA =
	"Tick each acceptance criterion **as soon as** it is met and verified, with `yard criteria tick <n> --note \"<how>\"`, not all at the end (`yard criteria` lists them, numbered). Run the checks that verify it with `yard check -- <command>` so the result is kept with its commit. Ticking `- [x]` in spec.md by hand still counts. When every criterion is ticked and the work is committed, run `yard spec status done`. Work on the open must-haves first (`(must)` in spec.md, or every criterion of a spec that marks no priority): only they hold up the merge. Once every must-have is met and the work is committed, `yard spec status done` works with shoulds and nice-to-haves still open; name those in your summary.";

export const HAND_OVER = `# Handing work to another chat

Each doc, prototype, investigation and project has chats of its own. When a message is really about another one, hand it over instead of working on it here:

- \`yard chat list\` — the chats you may write to, with their id, what each is about and who owns it.
- \`yard chat message <chat id|doc:<id>|project:<slug>> --file <path>\` — a message to that chat (\`-\` reads stdin). It arrives there marked as coming from this chat, and its agent answers with the same command. A project made from one of this chat's spec cards is listed with its slug in <projects-from-this-chat>.`;
