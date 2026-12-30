/* Fixtures for the Insights mod's page in the catalog (O37): stats of each kind (a number, a graph, a query to approve, a table) and two databases. */
import type { InsightCard, InsightSource } from "@yard/shared/contract";

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const DAYS = ["10 Sep", "13 Sep", "16 Sep", "19 Sep", "22 Sep", "25 Sep", "28 Sep", "1 Oct", "4 Oct", "7 Oct", "10 Oct"];
const SIGNUPS = [12, 14, 11, 19, 17, 22, 15, 24, 21, 26, 29];

const card = (c: Partial<InsightCard> & Pick<InsightCard, "id" | "title" | "viz">): InsightCard => ({
	boardId: "bd_insights",
	sourceId: "src_prod",
	sheetId: null,
	blockId: null,
	question: c.title,
	sql: "select 1",
	mapping: {},
	status: "approved",
	proposal: null,
	askedQuestion: null,
	error: null,
	refreshMinutes: 60,
	lastRunAt: ago(6),
	position: 0,
	latest: null,
	trend: [],
	columns: [],
	sourceName: "atlas-production",
	tables: [],
	createdAt: ago(60 * 24 * 7),
	...c,
});

const col = (name: string, type: string, access: "ai" | "people" = "ai") => ({ name, type, access, detected: access === "people" ? ("personal" as const) : null, own: false, derived: false });

export const STATS: InsightCard[] = [
	card({
		id: "st_1",
		title: "New signups, last 7 days",
		viz: "stat",
		mapping: { value: "signups", label: "label" },
		latest: { id: "sn_1", result: { columns: ["signups", "label"], rows: [{ signups: 184, label: "151 the week before" }], truncated: false, durationMs: 12 }, error: null, takenAt: ago(6) },
		trend: [121, 139, 151, 184],
		columns: [col("signups", "bigint"), col("label", "text")],
		tables: ["teams"],
	}),
	card({
		id: "st_2",
		title: "Paying teams",
		viz: "stat",
		mapping: { value: "teams" },
		latest: { id: "sn_2", result: { columns: ["teams"], rows: [{ teams: 312 }], truncated: false, durationMs: 8 }, error: null, takenAt: ago(6) },
		trend: [290, 298, 305, 312],
		columns: [col("teams", "bigint")],
		tables: ["teams", "subscriptions"],
	}),
	card({
		id: "st_3",
		title: "Signups per day",
		viz: "line",
		mapping: { x: "day", y: ["signups"] },
		latest: { id: "sn_3", result: { columns: ["day", "signups"], rows: DAYS.map((day, i) => ({ day, signups: SIGNUPS[i] })), truncated: false, durationMs: 31 }, error: null, takenAt: ago(6) },
		columns: [col("day", "date"), col("signups", "bigint")],
		tables: ["teams"],
	}),
	card({
		id: "st_4",
		title: "Failed payments per week",
		viz: "bar",
		status: "proposed",
		sql: "",
		proposal: { question: "How many payments failed each week?", sql: "select date_trunc('week', created_at) as week,\n       count(*) as failed\nfrom billing_events\nwhere type = 'payment_failed'\ngroup by 1 order by 1", title: "Failed payments per week", viz: "bar", mapping: { x: "week", y: ["failed"] }, at: ago(3) },
		lastRunAt: null,
	}),
	card({
		id: "st_5",
		title: "Newest customers",
		viz: "table",
		latest: {
			id: "sn_5",
			result: {
				columns: ["name", "email", "plan", "country"],
				rows: [
					{ name: "Dana Example", email: "dana@example.com", plan: "Team", country: "DE" },
					{ name: "Lee Example", email: "lee@example.com", plan: "Team", country: "NO" },
					{ name: "Kim Example", email: "kim@example.com", plan: "Free", country: "PT" },
				],
				truncated: false,
				durationMs: 9,
			},
			error: null,
			takenAt: ago(6),
		},
		columns: [col("name", "text", "people"), col("email", "text", "people"), col("plan", "text"), col("country", "text")],
		tables: ["customers"],
	}),
];

const table = (name: string, columns: string[]) => ({ schema: "public", name, visible: true, columns: columns.map((c) => ({ name: c, type: "text", nullable: false, visible: true, access: "ai" as const, detected: null })) });

export const SOURCES: InsightSource[] = [
	{
		id: "src_prod",
		workspaceId: "ws_story_insights",
		name: "atlas-production",
		display: "db.atlas.internal:5432/atlas",
		sslMode: "require",
		allowSelfSigned: false,
		tables: [table("teams", ["id", "created_at"]), table("subscriptions", ["id", "plan"]), table("customers", ["name", "email", "plan"]), table("billing_events", ["type", "created_at"])],
		introspectedAt: ago(60 * 5),
		stats: 5,
		createdAt: ago(60 * 24 * 30),
	},
	{
		id: "src_analytics",
		workspaceId: "ws_story_insights",
		name: "analytics-replica",
		display: "replica.atlas.internal:5432/analytics",
		sslMode: "verify-full",
		allowSelfSigned: false,
		tables: [],
		introspectedAt: null,
		stats: 0,
		createdAt: ago(60 * 24 * 2),
	},
];
