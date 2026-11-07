/**
 * Demo data for Home's screenshots: projects that wait on the person (two questions, a spec to review, one ready to
 * review), one working, and a goal waiting for a decision, as the workspace's container and goal lists answer them
 * (the capture stack seeds only one project, a draft). Plain data, so bun scripts can import it.
 */

/** A fixed clock, so screenshots do not change from run to run. */
const T0 = Date.UTC(2026, 9, 4, 9, 41, 0);
const at = (n: number) => new Date(T0 + n * 60_000).toISOString();

function project(n: number, title: string, status: "draft" | "ready" | "done", agentState: string, provider: "claude" | "codex") {
	const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24);
	return {
		id: `ctr_home${String(n).padStart(22, "0")}`,
		workspaceId: "ws_demo",
		slug,
		title,
		instructions: title,
		flow: "spec",
		status,
		agentState,
		error: null,
		errorAuth: false,
		setup: null,
		activity: null,
		plan: [],
		background: [],
		testRuns: [],
		reportAt: null,
		criteria: { done: status === "done" ? 4 : 1, total: 4, open: [], skipped: [], breakdown: null, acceptedAt: null, ticks: [], lastCheck: null },
		unstarted: false,
		convertedAt: null,
		chatId: `cht_home${String(n).padStart(22, "0")}`,
		blockId: null,
		links: [],
		chatLogBlockId: null,
		specBlockId: null,
		sourceSheetId: null,
		sourceDocId: null,
		linkedItems: [],
		context: [],
		closedAt: null,
		agent: { provider, model: null, effort: null },
		repos: [],
		mergeQueue: null,
		additions: 0,
		deletions: 0,
		projectApps: 0,
		attachments: [],
		createdBy: { id: "usr_demo", name: "Alex Kim" },
		createdAt: at(n),
		updatedAt: at(100 - n),
	};
}

export const DEMO_HOME_CONTAINERS = [
	project(1, "Bulk select for assets", "ready", "awaiting_input", "claude"),
	project(2, "Fix flaky upload test", "ready", "awaiting_input", "codex"),
	project(3, "Rename buckets to spaces", "draft", "idle", "claude"),
	project(4, "Search across sheets", "done", "idle", "codex"),
	project(5, "Dark mode for settings", "ready", "running", "claude"),
];

const goal = {
	id: "gol_home",
	workspaceId: "ws_demo",
	slug: "build-my-own-discord",
	title: "Build my own Discord",
	statement: "the chat app runs for 100 users",
	autonomy: "ask",
	alwaysAsk: [],
	state: "waiting",
	pausedAt: null,
	pausedBy: null,
	chatId: null,
	docId: null,
	repos: [],
	health: null,
	healthText: null,
	healthAt: null,
	reviewCap: 8,
	concurrency: 2,
	context: [],
	boardDocOn: false,
	createdBy: { id: "usr_demo", name: "Alex Kim" },
	createdAt: at(0),
	updatedAt: at(97),
	closedAt: null,
	changes: [],
	usage: { agentMs: 0, costUsd: 18, turns: 40 },
	criteria: { met: 3, total: 6 },
	projects: { total: 9, running: 1, review: 1, done: 3 },
	openQuestion: "Grow to 100k users without a rewrite?",
	needsYou: true,
	appChanges: 0,
	decisions: null,
	waiting: [],
	lastCheck: null,
	iteration: null,
	iterations: [],
	waitingFor: "question",
	stalls: 0,
};

/** The workspace's lists for Home's shots. */
export const DEMO_HOME_MOCKS = [
	{ path: "^/v1/workspaces/[^/]+/containers$", query: "closed=true", body: { containers: [] } },
	{ path: "^/v1/workspaces/[^/]+/containers$", query: "", body: { containers: DEMO_HOME_CONTAINERS } },
	{ path: "^/v1/workspaces/[^/]+/goals$", body: { goals: [goal], closedDocIds: [] } },
];
