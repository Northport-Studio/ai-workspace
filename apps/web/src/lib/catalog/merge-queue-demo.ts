/**
 * Demo projects for the merge queue's screenshots: Done projects, some of them in the queue at each state, as the
 * workspace's container list answers them (the capture stack seeds only one project, a draft). Plain data, so bun
 * scripts can import it.
 */

/** A fixed clock, so screenshots do not change from run to run. */
const T0 = Date.UTC(2026, 9, 4, 9, 41, 0);

type Place = { state: string; position: number; error: string | null; paused?: boolean } | null;

function project(n: number, title: string, status: "draft" | "ready" | "done", place: Place, over: { additions?: number; deletions?: number; agentState?: string; pr?: "open" | "conflicting" | null } = {}) {
	const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24);
	const pr = over.pr ? { number: 840 + n, url: `https://github.com/northport/atlas/pull/${840 + n}`, state: "open", mergeable: over.pr === "conflicting" ? "conflicting" : "mergeable" } : null;
	return {
		id: `ctr_demo${String(n).padStart(22, "0")}`,
		workspaceId: "ws_demo",
		slug,
		title,
		instructions: title,
		flow: "spec",
		status,
		agentState: over.agentState ?? "idle",
		error: null,
		activity: null,
		plan: [],
		criteria: { done: status === "done" ? 4 : 1, total: 4, open: [], skipped: [], breakdown: null, acceptedAt: null, ticks: [], lastCheck: null },
		unstarted: false,
		convertedAt: null,
		chatId: `cht_demo${String(n).padStart(22, "0")}`,
		blockId: null,
		links: [],
		chatLogBlockId: null,
		closedAt: null,
		agent: { provider: null, model: null, effort: null },
		repos: [
			{
				repoId: "rpo_demo",
				slug: "atlas",
				fullName: "northport/atlas",
				mode: "worktree",
				branch: `ctr/${slug}`,
				base: "origin/main",
				additions: over.additions ?? 40,
				deletions: over.deletions ?? 6,
				commits: 2,
				dirty: 0,
				pushed: !!pr,
				unpushed: 0,
				aheadBase: 2,
				behindBase: 0,
				upstreamBehind: 0,
				operation: null,
				conflicted: [],
				worktreeRemoved: false,
				pr,
			},
		],
		mergeQueue: place ? { paused: false, ...place } : null,
		additions: over.additions ?? 40,
		deletions: over.deletions ?? 6,
		createdBy: { id: "usr_demo", name: "Alex Kim" },
		createdAt: new Date(T0 + n * 60_000).toISOString(),
		updatedAt: new Date(T0 + n * 60_000).toISOString(),
	};
}

/** The sidebar of a workspace whose merge queue is busy, and two Done projects waiting to be picked. */
export const DEMO_QUEUE_CONTAINERS = [
	project(1, "Search box", "done", { state: "merging", position: 1, error: null }, { additions: 128, deletions: 14, pr: "open" }),
	project(2, "Filters panel", "done", { state: "resolving", position: 2, error: null }, { additions: 86, deletions: 9, agentState: "running", pr: "conflicting" }),
	project(3, "Sorting", "done", { state: "queued", position: 3, error: null }, { pr: "open" }),
	project(4, "Paging footer", "done", { state: "failed", position: 0, error: "CI failed in atlas: build, lint." }, { pr: "open" }),
	project(5, "Export to CSV", "done", null, { additions: 64, deletions: 3 }),
	project(6, "Bulk select", "done", null, { additions: 212, deletions: 38, pr: "open" }),
	project(7, "Keyboard shortcuts", "ready", null, { agentState: "running", additions: 18, deletions: 2 }),
];

/** The same workspace with its merge queue paused: every row still in the queue says so. */
export const DEMO_QUEUE_PAUSED = DEMO_QUEUE_CONTAINERS.map((c) => (c.mergeQueue && c.mergeQueue.state !== "failed" ? { ...c, mergeQueue: { ...c.mergeQueue, paused: true } } : c));
