/* Fixtures for the mod page (O32) and its Publish: a Jira sync mod with a draft, runs, cache and setup. */
import type { ModDetail, ModKvList, ModRunList, ModSetupDto, ModWebhookDto } from "@yard/shared/contract";

const now = Date.parse("2026-12-30T12:00:00Z");
export const at = (min: number): string => new Date(now + min * 60_000).toISOString();

const MANIFEST = {
	id: "jira",
	name: "Jira sync",
	version: "1.4.0",
	description: "Keeps Yard tasks and Jira issues in step, both ways.",
	needs: ["net: *.atlassian.net", "secret: JIRA_TOKEN", "task: write"],
	rules: "rules.md",
	settings: "settings.json",
	kv: { site: { scope: "org" }, cursor: { scope: "project" } },
	systems: { sync: { steps: "systems/sync.yaml", reads: ["task", "jira.issue"], on: ["every 10 min", "webhook"] } },
	actions: { move: { label: "Move in Jira", description: "Moves the issue to the column of the task's status.", steps: "actions/move.yaml", write: true, for: "task" } },
};

const SYNC = `steps:
  - { type: http, id: fetch, url: "https://{site}/rest/api/3/search" }
  - { type: map, id: issues, from: fetch.body.issues }
  - { type: ai, id: summary, prompt: "One line for each changed issue" }
  - { type: upsert, id: tasks, entity: task }
`;
const MOVE = `steps:
  - { type: http, id: move, method: POST, url: "https://{site}/rest/api/3/issue/{key}/transitions" }
  - { type: notify, id: tell, text: "Moved {key}" }
`;
const RULES = `# Jira sync\n\nWhen a task is linked to a Jira issue, say so in the reply and keep the key (ABC-123).\nNever close an issue in Jira; move it to Done and let a person close it.\n`;
const SETTINGS = `{\n  "columns": { "type": "string", "default": "To Do, In Progress, Done" },\n  "twoWay": { "type": "boolean", "default": true }\n}\n`;

const files: Record<string, string> = {
	"mod.json": `${JSON.stringify(MANIFEST, null, 2)}\n`,
	"README.md": "# Jira sync\n\n![The board](docs/board.png)\n\nLinks Yard tasks to Jira issues.\n",
	"rules.md": RULES,
	"settings.json": SETTINGS,
	"setup.json": '{ "steps": [] }\n',
	"systems/sync.yaml": SYNC,
	"actions/move.yaml": MOVE,
};

export const MOD: ModDetail = {
	id: "jira",
	name: "Jira sync",
	description: "Keeps Yard tasks and Jira issues in step, both ways.",
	by: "Mara Lind",
	icon: null,
	version: "1.4.0",
	source: "github",
	home: "workspace",
	projectId: null,
	on: true,
	feature: null,
	foldedInto: null,
	installs: [
		{ scope: "workspace", scopeId: "ws_demo", enabled: true, version: "1.4.0", settings: { twoWay: true, columns: "Backlog, Doing, Done" } },
		{ scope: "user", scopeId: "u1", enabled: true, version: "1.4.0", settings: null },
	],
	surfaces: ["task.panel", "palette"],
	copiedTo: null,
	copiedFrom: null,
	origin: { repo: "shed/yard-mods", path: "mods/jira", ref: "main", sha: "4be1c09" },
	openDrafts: 1,
	problems: [],
	manifest: MANIFEST,
	files,
	rev: 7,
	history: [
		{ rev: 7, message: "Map 'Blocked' to waiting", by: "Mara Lind", createdAt: at(-60 * 26) },
		{ rev: 6, message: "Sync every 10 minutes", by: "agent:builder", createdAt: at(-60 * 24 * 4) },
	],
	drafts: [
		{
			id: "drf_1",
			modId: "jira",
			status: "open",
			summary: "Retry a failed move once before it reports",
			by: "agent:builder",
			byName: "builder",
			baseRev: 7,
			changes: [{ path: "actions/move.yaml", before: MOVE, after: MOVE.replace("  - { type: notify", "  - { type: retry, id: again, of: move, times: 1 }\n  - { type: notify") }],
			newNeeds: [],
			problems: [],
			feedback: null,
			createdAt: at(-35),
			decidedAt: null,
		},
	],
	canEdit: true,
	canAdmin: true,
};

const run = (id: string, name: string, status: "done" | "failed" | "waiting", min: number, over: Partial<ModRunList["runs"][number]> = {}): ModRunList["runs"][number] => ({
	id,
	name,
	status,
	trigger: "webhook",
	by: null,
	byName: null,
	createdAt: at(min),
	ms: 1840,
	tokens: 0,
	error: null,
	steps: [
		{ type: "http", id: "fetch", ms: 920, ok: true, note: null },
		{ type: "upsert", id: "tasks", ms: 140, ok: status !== "failed", note: status === "failed" ? "403 from Jira" : null },
	],
	...over,
});

export const RUNS: ModRunList = {
	failedToday: 1,
	runs: [
		run("run_5", "jira.sync", "done", -4, { tokens: 1260 }),
		run("run_4", "jira.move", "failed", -18, { trigger: null, by: "u1", byName: "Mara Lind", error: "Jira said 403: the token cannot move issues in ABC." }),
		run("run_3", "jira.sync", "done", -14 - 60),
		run("run_2", "jira.sync", "waiting", -60 * 3, { trigger: "every 10 min" }),
		run("run_1", "jira.move", "done", -60 * 26, { trigger: null, by: "u2", byName: "Ode Park" }),
	],
};

export const KV: ModKvList = {
	bytes: 2304,
	entries: [
		{ scope: "org", key: "site", bytes: 48, updatedAt: at(-60 * 24 * 6), expiresAt: null },
		{ scope: "project", key: "cursor", bytes: 2256, updatedAt: at(-4), expiresAt: at(60 * 24) },
	],
};

export const SETUP: ModSetupDto = {
	steps: [
		{ type: "text", text: "Make an API token in Jira for the account the sync acts as." },
		{ type: "link", url: "https://id.atlassian.com/manage-profile/security/api-tokens", label: "Jira API tokens" },
		{ type: "secret", name: "JIRA_TOKEN", label: "API token" },
		{ type: "webhook", system: "sync", label: "Jira webhook" },
	],
	secrets: [{ name: "JIRA_TOKEN", scope: "org", forOrg: true, forMe: false, ready: true, setupStep: 3 }],
	networks: ["*.atlassian.net"],
	rateLimitedUntil: null,
	problems: [],
	oauth: [],
	answers: {},
	consent: null,
};

export const HOOKS: ModWebhookDto[] = [
	{ id: "wh_1", system: "sync", url: "https://yard.example/hooks/m/wh_1", verify: "hmac-sha256", header: "X-Hub-Signature", hasSecret: true, scope: "workspace", lastAt: at(-4), failCount: 0, lastError: null, createdAt: at(-60 * 24 * 30) },
];
