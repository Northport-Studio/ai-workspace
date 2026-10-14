/**
 * The review digest of a project's pull request: what changed, what to read closely, and what to do before
 * deploying. Everything but `ReviewExplanations` is computed on the runner without a model (`apps/runner/src/review`),
 * so the same `(baseSha, headSha)` always gives the same digest. The agent only writes the explanations, and their
 * schema has no field for groups, folds, order or read ticks.
 */
import { z } from "zod";

/** Where a change is listed. `readFirst` holds changes to existing code, riskiest first. */
export const ReviewGroup = z.enum(["readFirst", "moved", "sameEdit", "newCode", "setup", "tests", "folded"]).meta({ id: "ReviewGroup" });
export type ReviewGroup = z.infer<typeof ReviewGroup>;

/** Who calls a changed symbol, and how that was counted. Never more precise than it says. */
export const ReviewReach = z
	.object({
		/** Call sites at head outside tests (and outside the change itself). */
		callers: z.number().int().min(0),
		/** Call sites in tests, counted apart. */
		testCallers: z.number().int().min(0),
		/** One hop through a wrapper: "through `protectedProcedure`, about 129 procedures". */
		through: z.string().max(300).nullable(),
		/** `syntax`: from parsed trees; `text`: by `git grep -w`. */
		measured: z.enum(["syntax", "text"]),
		/** "By text at 8f8006f; not checked one by one." */
		note: z.string().max(300),
	})
	.meta({ id: "ReviewReach" });
export type ReviewReach = z.infer<typeof ReviewReach>;

/** Why a change is folded. A fold without a proof that holds does not exist. */
export const ReviewProof = z
	.object({
		/** A short name for the rule: "Same hash", "Comment only", "No other version moved". */
		rule: z.string().max(80),
		holds: z.boolean(),
		/** One sentence: what was checked and what would open the fold again. */
		detail: z.string().max(600),
	})
	.meta({ id: "ReviewProof" });
export type ReviewProof = z.infer<typeof ReviewProof>;

/** One line of a structure hunk. `collapsed` stands for a run of lines that did not change, with `text` saying so. */
export const ReviewHunkLine = z
	.object({
		kind: z.enum(["context", "add", "del", "rename", "collapsed"]),
		text: z.string().max(2000),
		oldLine: z.number().int().nullable(),
		newLine: z.number().int().nullable(),
	})
	.meta({ id: "ReviewHunkLine" });
export type ReviewHunkLine = z.infer<typeof ReviewHunkLine>;

export const ReviewHunk = z
	.object({
		path: z.string().max(1000),
		/** "function resolveActiveWorkspace", or the `@@` header for a file read as lines. */
		header: z.string().max(300),
		lines: z.array(ReviewHunkLine).max(400),
		/** Lines left out because the hunk was too long. */
		omitted: z.number().int().min(0),
	})
	.meta({ id: "ReviewHunk" });
export type ReviewHunk = z.infer<typeof ReviewHunk>;

export const ReviewSnapshotTable = z.object({
	name: z.string().max(200),
	/** `new`: created in this pull request. */
	status: z.enum(["new", "changed", "removed"]),
	columns: z.array(z.object({ name: z.string().max(200), type: z.string().max(200), status: z.enum(["new", "changed", "removed", "same"]) })).max(500),
	indexes: z.array(z.string().max(300)).max(200),
	foreignKeys: z.array(z.string().max(300)).max(200),
	/** Whether the migration SQL of the same pull request creates it. */
	inSql: z.boolean(),
});

export const ReviewPackage = z.object({ name: z.string().max(300), from: z.string().max(100).nullable(), to: z.string().max(100).nullable() });

export const ReviewRename = z.object({
	before: z.string().max(300),
	after: z.string().max(300),
	/** The rule that paired them: "Prefix dropped", "Same body". */
	pairedBy: z.string().max(120),
	/** An uncertain pairing: shown as "A guess, check". */
	guess: z.boolean(),
});

/** What a reader by meaning found in a file it understands. */
export const ReviewMeaning = z
	.discriminatedUnion("type", [
		z.object({ type: z.literal("snapshot"), tables: z.array(ReviewSnapshotTable).max(300), previous: z.string().max(1000).nullable(), sql: z.array(z.string().max(1000)).max(50) }),
		z.object({ type: z.literal("journal"), entries: z.array(z.object({ tag: z.string().max(300), inPullRequest: z.boolean() })).max(50) }),
		z.object({
			type: z.literal("lockfile"),
			format: z.string().max(40),
			added: z.array(ReviewPackage).max(500),
			removed: z.array(ReviewPackage).max(500),
			moved: z.array(ReviewPackage).max(500),
			/** Manifests changed in the same pull request. */
			manifests: z.array(z.string().max(1000)).max(50),
		}),
		z.object({ type: z.literal("generated"), detected: z.string().max(300), source: z.string().max(1000).nullable() }),
		z.object({ type: z.literal("renames"), rows: z.array(ReviewRename).max(300), breaking: z.string().max(400).nullable() }),
	])
	.meta({ id: "ReviewMeaning" });
export type ReviewMeaning = z.infer<typeof ReviewMeaning>;

export const ReviewChange = z
	.object({
		/** Stable across commits: path, symbol kind and name. */
		id: z.string().max(600),
		group: ReviewGroup,
		/** "Behaviour changed", "Moved, 2 paths", "Same edit ×35", "Generated", "Lockfile", … */
		kind: z.string().max(80),
		paths: z.array(z.string().max(1000)).min(1).max(500),
		/** The symbol, or null for a whole file. */
		symbol: z.object({ name: z.string().max(300), kind: z.string().max(40) }).nullable(),
		additions: z.number().int().min(0),
		deletions: z.number().int().min(0),
		/** Of what the change is at head: a read tick holds only while this stays the same. */
		contentHash: z.string().max(80),
		reach: ReviewReach.nullable(),
		/** "TypeScript, structure", "Lockfile, meaning", "Lines". */
		readAs: z.string().max(80),
		proof: ReviewProof.nullable(),
		meaning: ReviewMeaning.nullable(),
		risk: z.object({ score: z.number(), reason: z.string().max(300) }),
		/** A deterministic one-liner ("Body changed, 2 conditions added"); the agent's sentence replaces it when there is one. */
		summary: z.string().max(400),
		hunks: z.array(ReviewHunk).max(50),
	})
	.meta({ id: "ReviewChange" });
export type ReviewChange = z.infer<typeof ReviewChange>;

export const ReviewSetupType = z.enum(["migration", "envNew", "envRemoved", "cron", "routes", "compose", "versions", "inputs", "removed", "guide"]).meta({ id: "ReviewSetupType" });
export type ReviewSetupType = z.infer<typeof ReviewSetupType>;

export const ReviewSetupItem = z
	.object({
		type: ReviewSetupType,
		title: z.string().max(300),
		detail: z.string().max(1000),
		paths: z.array(z.string().max(1000)).max(200),
		/** Copy-ready: an `.env` block, a cron line, a version constraint. */
		snippet: z.string().max(4000).nullable(),
	})
	.meta({ id: "ReviewSetupItem" });
export type ReviewSetupItem = z.infer<typeof ReviewSetupItem>;

export const ReviewStats = z
	.object({
		linesChanged: z.number().int().min(0),
		linesToRead: z.number().int().min(0),
		setupSteps: z.number().int().min(0),
		foldedLines: z.number().int().min(0),
		/** Lines that moved or repeat an identical edit: counted once, so an estimate. */
		movedOrRepeated: z.number().int().min(0),
		files: z.number().int().min(0),
		/** The parsers used, by name: "TypeScript", "Rust", "Lockfile". */
		parsers: z.array(z.string().max(40)).max(50),
		/** Files read as lines: no grammar, or one that failed to parse. */
		unparsed: z.array(z.object({ path: z.string().max(1000), reason: z.enum(["noGrammar", "parseError", "tooLarge", "binary"]) })).max(500),
	})
	.meta({ id: "ReviewStats" });
export type ReviewStats = z.infer<typeof ReviewStats>;

export const ReviewDigest = z
	.object({
		baseSha: z.string().max(64),
		headSha: z.string().max(64),
		/** The diff was above the size guard: the rest is listed as lines. */
		truncated: z.boolean(),
		stats: ReviewStats,
		changes: z.array(ReviewChange),
		setup: z.array(ReviewSetupItem).max(300),
	})
	.meta({ id: "ReviewDigest" });
export type ReviewDigest = z.infer<typeof ReviewDigest>;

/** The agent's words. Nothing here can move a change between groups, fold it, order it or tick it. */
export const ReviewExplanations = z
	.object({
		whatChanged: z.array(z.object({ text: z.string().min(1).max(600), changeIds: z.array(z.string().max(600)).max(20) })).max(12),
		perChange: z.record(z.string().max(600), z.string().min(1).max(400)),
	})
	.strict()
	.meta({ id: "ReviewExplanations" });
export type ReviewExplanations = z.infer<typeof ReviewExplanations>;

export const ReviewStatus = z.enum(["pending", "ready", "failed"]).meta({ id: "ReviewStatus" });
export type ReviewStatus = z.infer<typeof ReviewStatus>;

/** A repository of the project the digest can be shown for. */
export const ReviewRepo = z.object({ slug: z.string(), name: z.string(), base: z.string(), prNumber: z.number().int().nullable(), prUrl: z.string().nullable() }).meta({ id: "ReviewRepo" });

export const ReviewState = z
	.object({
		repo: z.string(),
		repos: z.array(ReviewRepo),
		status: ReviewStatus,
		digest: ReviewDigest.nullable(),
		explanations: ReviewExplanations.nullable(),
		/** The agent was asked for the explanations and has not answered yet: poll for them. */
		explaining: z.boolean(),
		/** This user's ticks that still hold: change id → when it was read. */
		reads: z.record(z.string(), z.string()),
		error: z.string().nullable(),
		computedAt: z.string().nullable(),
	})
	.meta({ id: "ReviewState" });
export type ReviewState = z.infer<typeof ReviewState>;

export const ReviewReadBody = z.object({ contentHash: z.string().min(1).max(80) }).meta({ id: "ReviewReadBody" });
export const ReviewChecklist = z.object({ markdown: z.string() }).meta({ id: "ReviewChecklist" });
