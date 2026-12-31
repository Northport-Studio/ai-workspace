/**
 * Insights (docs/public/features/monitors.md): read-only database sources, boards, cards and stats an agent proposes
 * and a person approves. Re-exported by `monitors.ts`.
 */
import { z } from "zod";
import { AgentProvider } from "./agent-events.ts";
import { SealedSecret } from "./vault.ts";

export const InsightSslMode = z.enum(["disable", "require", "verify-full"]).meta({ id: "InsightSslMode" });

/** Who gets a column's values: `ai` ("AI can read"), or `people` ("Only people": shown in the app, never sent to a model). */
export const InsightAccess = z.enum(["ai", "people"]).meta({ id: "InsightAccess" });
export type InsightAccess = z.infer<typeof InsightAccess>;
/** What the column's name and type look like (`packages/monitors/src/personal.ts`); a detected column starts as `people`. */
export const InsightDetected = z.enum(["personal"]).nullable().meta({ id: "InsightDetected" });
export type InsightDetected = z.infer<typeof InsightDetected>;

/** `visible` is the flag from before field access and follows `access`: true when the AI can read the column. */
export const InsightColumn = z.object({ name: z.string(), type: z.string(), nullable: z.boolean(), visible: z.boolean(), access: InsightAccess, detected: InsightDetected }).meta({ id: "InsightColumn" });
export type InsightColumn = z.infer<typeof InsightColumn>;
export const InsightTable = z
	.object({ schema: z.string(), name: z.string(), visible: z.boolean(), columns: z.array(InsightColumn) })
	.meta({ id: "InsightTable" });
export type InsightTable = z.infer<typeof InsightTable>;

export const InsightSource = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		name: z.string(),
		/** Host, port and database only; the URL with its credentials is sealed. */
		display: z.string(),
		sslMode: InsightSslMode,
		allowSelfSigned: z.boolean(),
		tables: z.array(InsightTable),
		introspectedAt: z.string().nullable(),
		/** How many stats ask this database: they go with it when it is removed. */
		stats: z.number().int(),
		createdAt: z.string(),
	})
	.meta({ id: "InsightSource" });
export type InsightSource = z.infer<typeof InsightSource>;
export const InsightSourceList = z.object({ sources: z.array(InsightSource) }).meta({ id: "InsightSourceList" });

/**
 * Where an insight source's URL points, without its credentials: what the app shows, and what the runner checks the
 * sealed URL against before it connects (decision 22), so the label people see cannot lie about where queries go.
 */
export const InsightTarget = z
	.object({ host: z.string().min(1).max(500), port: z.number().int().min(1).max(65535).nullable(), database: z.string().max(500) })
	.meta({ id: "InsightTarget" });
export type InsightTarget = z.infer<typeof InsightTarget>;

/** The target of a postgres:// URL; null when it is not one. */
export function insightTargetOf(url: string): InsightTarget | null {
	try {
		const u = new URL(url);
		if (!/^postgres(ql)?:$/i.test(u.protocol) || !u.hostname) return null;
		return { host: u.hostname, port: u.port ? Number(u.port) : null, database: decodeURIComponent(u.pathname.replace(/^\//, "")) };
	} catch {
		return null;
	}
}

/** How a target is shown: `host:port/database`. */
export const insightDisplay = (t: InsightTarget): string => `${t.host}${t.port ? `:${t.port}` : ""}${t.database ? `/${encodeURIComponent(t.database)}` : ""}`;

/** The target a stored `display` names (the inverse of `insightDisplay`, and of what sources showed before). */
export function parseInsightDisplay(display: string): InsightTarget | null {
	return insightTargetOf(`postgres://${display}`);
}

/** The connection URL comes `sealedUrl`, sealed in the browser to the org vault with its `target` beside it; `url` is from a client older than the vault. */
export const CreateInsightSourceBody = z
	.object({
		name: z.string().trim().min(1).max(100),
		url: z.string().regex(/^postgres(ql)?:\/\//i, "Use a postgres:// URL").max(2000).optional(),
		sealedUrl: SealedSecret.optional(),
		target: InsightTarget.optional(),
		sslMode: InsightSslMode.default("require"),
		allowSelfSigned: z.boolean().default(false),
	})
	.meta({ id: "CreateInsightSourceBody" });
export const PatchInsightSourceBody = z
	.object({
		name: z.string().trim().min(1).max(100).optional(),
		url: z.string().regex(/^postgres(ql)?:\/\//i).max(2000).optional(),
		sealedUrl: SealedSecret.optional(),
		target: InsightTarget.optional(),
		sslMode: InsightSslMode.optional(),
		allowSelfSigned: z.boolean().optional(),
		/**
		 * Field access: a table's own switch (`visible`) and, per column, `access`. Only the tables and columns sent
		 * change. A column sent with `visible` alone (the flag from before field access) sets `people` for false.
		 */
		tables: z.array(z.object({ schema: z.string().max(200), name: z.string().max(200), visible: z.boolean().optional(), columns: z.array(z.object({ name: z.string().max(200), access: InsightAccess.optional(), visible: z.boolean().optional() })).max(2000).default([]) })).max(2000).optional(),
	})
	.meta({ id: "PatchInsightSourceBody" });
/** A stat's own choice per result column; null takes the choice away, so the column follows its table again. */
export const PatchCardColumnsBody = z.object({ columns: z.record(z.string().min(1).max(200), InsightAccess.nullable()) }).meta({ id: "PatchCardColumnsBody" });

export const InsightViz = z.enum(["stat", "table", "line", "bar"]).meta({ id: "InsightViz" });
export type InsightViz = z.infer<typeof InsightViz>;

/** Which columns a chart draws. `horizontal`: a `bar` chart's bars lie on their side, one row per bar in the query's order (steps one after another, or long names). */
export const InsightMapping = z
	.object({ x: z.string().optional(), y: z.array(z.string()).optional(), value: z.string().optional(), label: z.string().optional(), horizontal: z.boolean().optional() })
	.meta({ id: "InsightMapping" });
export type InsightMapping = z.infer<typeof InsightMapping>;

/** What a model's answer to "ask" must parse as. */
export const InsightQuery = z
	.object({ sql: z.string().min(1).max(20_000), title: z.string().min(1).max(200), viz: InsightViz, mapping: InsightMapping })
	.meta({ id: "InsightQuery" });
export type InsightQuery = z.infer<typeof InsightQuery>;

export const InsightResult = z
	.object({
		columns: z.array(z.string()),
		rows: z.array(z.record(z.string(), z.unknown())),
		truncated: z.boolean(),
		durationMs: z.number().int(),
	})
	.meta({ id: "InsightResult" });
export type InsightResult = z.infer<typeof InsightResult>;

/**
 * A column of a stat's result and who gets its values. `access` is what applies: the stat's own choice (`own`), else
 * the choice of the source column of that name, else `people` when the name looks personal or the query reads from
 * what the AI may not read (`derived`), else `ai`.
 */
export const InsightResultColumn = z
	.object({
		name: z.string(),
		/** The source column's type, else what the values look like; empty when neither is known. */
		type: z.string(),
		access: InsightAccess,
		detected: InsightDetected,
		/** The access is this stat's own choice, not the table's. */
		own: z.boolean(),
		/** Not a column of the source by name, in a query that names an "Only people" column or a table turned off: held back until a person decides. */
		derived: z.boolean(),
	})
	.meta({ id: "InsightResultColumn" });
export type InsightResultColumn = z.infer<typeof InsightResultColumn>;

export const InsightSnapshot = z
	.object({ id: z.string(), result: InsightResult.nullable(), error: z.string().nullable(), takenAt: z.string() })
	.meta({ id: "InsightSnapshot" });
export type InsightSnapshot = z.infer<typeof InsightSnapshot>;

/** `proposed`: no query of the card was approved by a person yet, so it never ran. */
export const InsightCardStatus = z.enum(["proposed", "approved"]).meta({ id: "InsightCardStatus" });
export type InsightCardStatus = z.infer<typeof InsightCardStatus>;

/** A query an agent wrote from a question, waiting for a person: it does not run before it is approved. */
export const InsightProposal = z
	.object({ question: z.string(), sql: z.string(), title: z.string(), viz: InsightViz, mapping: InsightMapping, at: z.string() })
	.meta({ id: "InsightProposal" });
export type InsightProposal = z.infer<typeof InsightProposal>;

/** Minutes between a stat's runs by itself: every hour or every day. Null: only when a person runs it. */
export const StatRefresh = z.union([z.literal(60), z.literal(1440)]).nullable().meta({ id: "StatRefresh" });

export const InsightCard = z
	.object({
		id: z.string(),
		boardId: z.string(),
		/** The database it asks, and the tab and stat block that show it (`sheetId` null: the first tab; `blockId` null: a card from before stats). */
		sourceId: z.string(),
		sheetId: z.string().nullable(),
		blockId: z.string().nullable(),
		question: z.string(),
		title: z.string(),
		/** The approved query, the only one that runs. Empty while `status` is `proposed`. */
		sql: z.string(),
		viz: InsightViz,
		mapping: InsightMapping,
		status: InsightCardStatus,
		/** The query waiting for approval. Beside an approved query, that one and its last result stay shown until this is approved. */
		proposal: InsightProposal.nullable(),
		/** The question the block's agent is working on, until its query arrives as `proposal`. */
		askedQuestion: z.string().nullable(),
		/** Why the last run failed; null after one that worked. */
		error: z.string().nullable(),
		refreshMinutes: z.number().int().nullable(),
		lastRunAt: z.string().nullable(),
		position: z.number().int(),
		latest: InsightSnapshot.nullable(),
		/** The single value of the last snapshots, oldest first, for `stat` cards. */
		trend: z.array(z.number()),
		/** The columns of the last result, each with who gets its values. Empty before the first result. */
		columns: z.array(InsightResultColumn),
		/** The database's name, and the tables the approved query reads from ("users, projects"), for the line under a stat. */
		sourceName: z.string(),
		tables: z.array(z.string()),
		createdAt: z.string(),
	})
	.meta({ id: "InsightCard" });
export type InsightCard = z.infer<typeof InsightCard>;

export const InsightBoard = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		sourceId: z.string(),
		name: z.string(),
		/** The hidden holder of a tab's stats: `sheetId` is the tab (null: the first tab). A board that is not a holder has not been moved to a tab yet. */
		holder: z.boolean(),
		sheetId: z.string().nullable(),
		refreshMinutes: z.number().int().nullable(),
		lastRefreshedAt: z.string().nullable(),
		cards: z.array(InsightCard),
		createdAt: z.string(),
	})
	.meta({ id: "InsightBoard" });
export type InsightBoard = z.infer<typeof InsightBoard>;
export const InsightBoardList = z.object({ boards: z.array(InsightBoard.omit({ cards: true }).extend({ cardCount: z.number().int() })) }).meta({ id: "InsightBoardList" });

export const CreateInsightBoardBody = z
	.object({ name: z.string().trim().min(1).max(100), sourceId: z.string(), refreshMinutes: z.number().int().min(5).max(1440).nullable().default(60) })
	.meta({ id: "CreateInsightBoardBody" });
export const PatchInsightBoardBody = z
	.object({ name: z.string().trim().min(1).max(100).optional(), refreshMinutes: z.number().int().min(5).max(1440).nullable().optional() })
	.meta({ id: "PatchInsightBoardBody" });

export const AskInsightBody = z.object({ question: z.string().trim().min(3).max(1000) }).meta({ id: "AskInsightBody" });
export const PatchInsightCardBody = z
	.object({
		title: z.string().trim().min(1).max(200).optional(),
		/** Only redraws: nothing runs. */
		viz: InsightViz.optional(),
		mapping: InsightMapping.optional(),
		position: z.number().int().min(0).optional(),
		/** A query a person wrote or changed: saving it approves it, and it runs. */
		sql: z.string().trim().min(1).max(20_000).optional(),
		refreshMinutes: StatRefresh.optional(),
	})
	.meta({ id: "PatchInsightCardBody" });

/** Which agent writes the query; absent: the workspace's default (`AgentChoice`). */
const StatAgent = { provider: AgentProvider.optional(), model: z.string().max(80).optional(), effort: z.string().max(20).optional() };

/** "Add stat": the question goes to the block's own chat, and comes back as a query to approve. */
export const CreateStatBody = z
	.object({
		/** The tab the stat is on; null or absent: the first tab. */
		sheetId: z.string().max(40).nullable().optional(),
		/** Asked on the Insights page: the stat goes on the first tab of the board "Stats" when there is one (`sheetId` is ignored then), else on the first tab. */
		place: z.enum(["insights"]).optional(),
		/** The stat block the browser already drew. Absent: the API adds the block to the tab. */
		blockId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
		sourceId: z.string().max(64),
		question: z.string().trim().min(3).max(1000),
		/** "Show as"; absent lets the result decide. */
		viz: InsightViz.optional(),
		...StatAgent,
	})
	.meta({ id: "CreateStatBody" });
/** A stat with the chat its agent works in. */
export const StatAsked = z.object({ card: InsightCard, chatId: z.string(), blockId: z.string() }).meta({ id: "StatAsked" });
export const StatList = z.object({ stats: z.array(InsightCard) }).meta({ id: "StatList" });
export const ApproveStatBody = z.object({ /** The query as the person edited it; absent approves the proposed one as written. */ sql: z.string().trim().min(1).max(20_000).optional() }).meta({ id: "ApproveStatBody" });
export const AskStatBody = z.object({ question: z.string().trim().min(3).max(1000), ...StatAgent }).meta({ id: "AskStatBody" });
export const FixStatBody = z.object({ ...StatAgent }).meta({ id: "FixStatBody" });
export const RunStatsBody = z.object({ /** The tab; null or absent: the first tab. */ sheetId: z.string().max(40).nullable().optional() }).meta({ id: "RunStatsBody" });
