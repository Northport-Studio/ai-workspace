/**
 * Stand-in API answers for the Insights captures: the test stack has no database to ask, so the page's stats and the
 * source's tables come from here (`mocks` in targets.ts). Made-up rows, used by the capture only; nothing is seeded.
 */
import type { InsightCard, InsightSource } from "@yard/shared/contract";

const SOURCE_ID = "isrc_useyardproduction000000000";
const column = (name: string, type: string, access: "ai" | "people" = "ai", detected: "personal" | null = null) => ({ name, type, nullable: false, visible: access === "ai", access, detected });

export const DEMO_INSIGHT_SOURCE: InsightSource = {
	id: SOURCE_ID,
	workspaceId: "ws",
	name: "useyard-production",
	display: "db.northport.dev:5432/useyard",
	sslMode: "require",
	allowSelfSigned: false,
	introspectedAt: "2026-10-10T08:00:00.000Z",
	stats: 3,
	createdAt: "2026-10-01T09:00:00.000Z",
	tables: [
		{ schema: "public", name: "users", visible: true, columns: [column("id", "uuid"), column("name", "text", "people", "personal"), column("email", "text", "people", "personal"), column("plan", "text"), column("country", "text"), column("created_at", "timestamptz"), column("last_ip", "inet", "people", "personal")] },
		{ schema: "public", name: "workspaces", visible: true, columns: [column("id", "uuid"), column("user_id", "uuid"), column("title", "text"), column("created_at", "timestamptz")] },
		{ schema: "public", name: "projects", visible: true, columns: [column("id", "uuid"), column("workspace_id", "uuid"), column("status", "text"), column("started_at", "timestamptz")] },
		{ schema: "public", name: "sessions", visible: false, columns: [column("id", "uuid"), column("user_id", "uuid"), column("token", "text", "people", "personal"), column("expires_at", "timestamptz")] },
	],
};

const card = (id: string, title: string, viz: InsightCard["viz"], mapping: InsightCard["mapping"], columns: string[], rows: Record<string, unknown>[], tables: string[], access: Record<string, "people"> = {}): InsightCard => ({
	id,
	boardId: "ibrd_stats000000000000000000000",
	sourceId: SOURCE_ID,
	sheetId: null,
	blockId: `blk_${id.slice(5)}`,
	question: title,
	title,
	sql: `select … from ${tables.join(", ")}`,
	viz,
	mapping,
	status: "approved",
	proposal: null,
	askedQuestion: null,
	error: null,
	refreshMinutes: 60,
	lastRunAt: new Date(Date.now() - 6 * 60_000).toISOString(),
	position: 0,
	latest: { id: `isnp_${id.slice(5)}`, result: { columns, rows, truncated: false, durationMs: 12 }, error: null, takenAt: new Date(Date.now() - 6 * 60_000).toISOString() },
	trend: [],
	columns: columns.map((name) => ({ name, type: name === "created_at" ? "timestamptz" : name === "accounts" || name === "signups" ? "bigint" : "text", access: access[name] ?? "ai", detected: access[name] ? "personal" : null, own: false, derived: false })),
	sourceName: "useyard-production",
	tables,
	createdAt: "2026-10-02T09:00:00.000Z",
});

export const DEMO_INSIGHT_STATS: InsightCard[] = [
	card("icrd_funnel0000000000000000000", "Where new accounts stop, this week", "bar", { x: "step", y: ["accounts"], horizontal: true }, ["step", "accounts"], [{ step: "Signed up", accounts: 38 }, { step: "Connected a repository", accounts: 24 }, { step: "Created a workspace", accounts: 17 }, { step: "Started work", accounts: 12 }], ["users", "workspaces", "projects"]),
	card("icrd_signups000000000000000000", "Sign-ups this week", "stat", { value: "signups", label: "compared" }, ["signups", "compared"], [{ signups: 38, compared: "14 more than the week before" }], ["users"]),
	card("icrd_newest0000000000000000000", "Newest customers", "table", {}, ["name", "email", "plan", "country", "created_at"], [{ name: "Dana Example", email: "dana@example.com", plan: "Team", country: "DE", created_at: "10 Oct" }, { name: "Lee Example", email: "lee@example.com", plan: "Team", country: "NO", created_at: "10 Oct" }], ["users"], { name: "people", email: "people" }),
];

const SOURCES = { path: "^/v1/workspaces/[^/]+/insights/sources$", method: "GET" as const, body: { sources: [DEMO_INSIGHT_SOURCE] } };
const stats = (list: InsightCard[]) => ({ path: "^/v1/workspaces/[^/]+/stats$", query: "place=insights", method: "GET" as const, body: { stats: list, scope: "stats-board" } });

/** The Insights page with three stats on one source. */
export const DEMO_INSIGHTS_MOCKS = [SOURCES, stats(DEMO_INSIGHT_STATS)];
/** A source is connected and nothing was asked yet. */
export const DEMO_INSIGHTS_NO_STAT_MOCKS = [SOURCES, stats([])];
