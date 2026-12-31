/** What a turn's prompt says about the workspace's monitors, and the instructions of "Draft monitors". */

export const MONITORS_ACTION = `# Monitors

The workspace has monitors that run on its computer: flows (multi-step HTTP checks with assertions), cron monitors (a job pings a URL) and environments (variables such as \`HOST\` that flows read as \`{{env.HOST}}\`). \`yard flow|cron|env|insight\` work with them directly (\`yard flow --help\` lists the commands); \`yard-canvas monitor <id>\` puts one on the canvas.

- When asked to build or fix a check, do it: \`yard flow create <file.json>\`, \`yard flow run <id>\` (it prints every step and why a failing one failed), fix the step with \`yard flow update <id> <file.json>\`, run it again until it passes or the failure is the target's.
- Templates: \`{{env.X}}\`, \`{{steps.0.body.id}}\` (an earlier step's response), \`{{captures.token}}\` (a step's \`"captures": [{ "name": "token", "path": "body.token" }]\`), \`{{response.body.x}}\` in assertions. Assertions: \`status_code\`, \`response_time\`, \`field_exists\`, \`field_equals\`, \`condition\` (\`{ "left": "{{response.body.count}}", "operator": "gt", "right": "0" }\`), \`response_schema\`.
- Secrets (tokens, passwords) never go in a step or a file: set them with \`yard env set <environment> <NAME> - --secret\` from stdin when you have them, else ask the person to set them, and use \`{{env.NAME}}\`.
- Drafts. When you write monitors from a repository (rather than fix one that exists), make them drafts: \`yard flow create <file.json> --draft\`, \`yard cron create <file.json> --draft\`, \`yard env set <environment> <NAME> <value> --create --draft\`. A draft gets a block on the workspace's own document, does not run or alert, and a person turns it on. A draft's secret is only named: \`yard env set <environment> <NAME> --secret --create --draft\` with no value; the person types it under "Needs you".
- Linked files. Say which files a monitor was written from with \`--source <repo>:<path>\`, once for every file (the route, the OpenAPI document, the env example): the monitor then says when one of them changes. \`yard flow update <id> <file.json>\` confirms them again; add \`--source\` for a file you newly read.
- In a project, every monitor you make is a draft of that project: it is listed under "Made by this project", and a person merges it into the workspace (it then runs there and gets a block on a canvas). Do not tell people it is running.
- When a flow in the context lists linked files that changed, read the changes (the commits are named), say whether the flow still holds, and propose changed steps if it does not. Apply them with \`yard flow update\` only once the person agrees.
- When asked to suggest monitors rather than create them, end the reply with one \`monitor\` action per monitor; the person confirms each card:

\`\`\`json chat-actions
[{ "kind": "monitor", "monitor": "flow", "name": "Checkout API", "why": "the checkout endpoint the web app calls", "schedule": "5m", "environment": "production",
   "steps": [{ "id": "s1", "name": "Health", "method": "GET", "url": "{{env.HOST}}/health", "assertions": [{ "type": "status_code", "expected": 200 }] }] },
 { "kind": "monitor", "monitor": "cron", "name": "Nightly backup", "schedule": "0 3 * * *", "graceSeconds": 600 },
 { "kind": "monitor", "monitor": "environment", "name": "production", "variables": [{ "name": "HOST", "value": "https://api.example.com" }], "secrets": ["API_TOKEN"] }]
\`\`\``;

/** What "Draft monitors" looks for in a repository. */
export type DraftMonitorKind = "flow" | "cron" | "environment";

export interface DraftMonitorsInput {
	/** Directory names under `repos/` (as `yard repo list` shows them). */
	repos: string[];
	kinds: DraftMonitorKind[];
	/** One optional line from the person ("skip the admin routes"). */
	note?: string | null;
	/** What the workspace already has, one line per monitor (`existingMonitorLines`); empty or absent: nothing yet. */
	existing?: string[];
	/** Asked in a project, whose repositories are directories of its own, not under `repos/`. */
	inProject?: boolean;
}

const DRAFT_KINDS: Record<DraftMonitorKind, { find: string; make: string }> = {
	flow: {
		find: "API surfaces: route files and OpenAPI documents. One flow per surface a person would want checked (sign in, a list, a health or status endpoint), a few steps each, never one per route.",
		make: "`yard flow create <file.json> --draft --source <repo>:<path>`",
	},
	cron: {
		find: "Scheduled jobs: cron tables, workflow schedules, queue or worker schedules. One cron monitor per job, with the schedule the code says.",
		make: "`yard cron create <file.json> --draft --source <repo>:<path>`",
	},
	environment: {
		find: "Env example files (`.env.example`, `*.env.example`). One environment per file, with the variables the flows name.",
		make: "`yard env set <environment> <NAME> <value> --create --draft --source <repo>:<path>`",
	},
};

const DRAFT_NOUNS: Record<DraftMonitorKind, string> = { flow: "flows", cron: "cron monitors", environment: "environments" };
const draftKinds = (kinds: DraftMonitorKind[]) => (["flow", "cron", "environment"] as const).filter((kind) => kinds.includes(kind));
/** "a", "a and b", "a, b and c". */
const listed = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/**
 * What the chat shows for "Draft monitors": one plain sentence under the person's name, saying what was asked for and
 * where it goes ("in the canvas Monitors"), and their optional line. The instructions are not part of it: they reach the
 * agent with the turn's prompt (`draftMonitorsInstructions`).
 */
export function draftMonitorsMessage(input: Pick<DraftMonitorsInput, "repos" | "kinds" | "note"> & { where: string }): string {
	const sentence = `Draft monitors for ${listed([...new Set(input.repos)])}: ${listed(draftKinds(input.kinds).map((kind) => DRAFT_NOUNS[kind]))}, in ${input.where}.`;
	const note = input.note?.trim();
	return note ? `${sentence}\n\n${note}` : sentence;
}

/**
 * The fixed instructions of "Draft monitors": what the workspace agent is told, in the prompt of the turn the dialog
 * starts (and of a retry of it), for the repositories, kinds and tab the person chose. The chat shows one sentence.
 */
export function draftMonitorsInstructions(input: DraftMonitorsInput): string {
	const repos = [...new Set(input.repos)];
	const kinds = draftKinds(input.kinds);
	const names = repos.map((repo) => (input.inProject ? `\`${repo}/\`` : `\`repos/${repo}\``)).join(", ");
	const existing = input.existing ?? [];
	const lines = [
		"# Draft monitors",
		"",
		`The message below was sent from the “Draft monitors” dialog: draft monitors for ${repos.join(", ")}: ${kinds.map((kind) => DRAFT_NOUNS[kind]).join(", ")}. The chat shows only that one sentence; this is what to do for it.`,
		"",
		`1. Read ${names} ${input.inProject ? "in this project's directory" : "under \`~/workspace\`"}. They are read-only copies: change nothing in them.`,
		...(existing.length
			? [
					"2. The workspace already has these monitors (a draft counts: someone is still reviewing it):",
					...existing.map((line) => `   ${line}`),
					"   Draft nothing a second time. Leave out a surface, a job or an env file that one of them already checks (the same file, the same requests, the same schedule), and never change, run or delete an existing monitor here. A flow you draft uses an existing environment's variables (`{{env.NAME}}`) instead of a second environment for the same values. Where an existing monitor misses something you found (a new route on a surface it checks, a variable its environment lacks), draft nothing for it: name it at the end with what it lacks.",
				]
			: ["2. The workspace has no monitors yet: everything you find is new."]),
		"3. Look for:",
		...kinds.map((kind) => `   - ${DRAFT_KINDS[kind].find}`),
		"4. Create each one as a draft:",
		...kinds.map((kind) => `   - ${DRAFT_KINDS[kind].make}`),
		"   Give one `--source <repo>:<path>` for EVERY file a monitor was written from (the route, the OpenAPI document, the env example), also when they are in different repositories. A draft does not run and does not alert until a person turns it on.",
		"5. Take values from the repository where it states them (a host in an env example). Never put the value of a secret anywhere: not in a step, a file, a command or this chat. Name it only: `yard env set <environment> <NAME> --secret --create --draft` creates it empty, and steps use `{{env.NAME}}`. The person types it under \"Needs you\".",
		"6. Do not run the drafts, do not turn them on, and do not propose `monitor` cards for them: their blocks are the proposal.",
		`7. End by saying what you drafted, by kind and name, which are ready to turn on, and which values each of the others still needs${existing.length ? ". Then say what you left out because a monitor already covers it, and what an existing monitor lacks" : ""}.`,
	];
	const note = input.note?.trim();
	if (note) lines.push("", `The person added a line of their own (it is in the message too). Follow it: ${note}`);
	return lines.join("\n");
}
