import { describe, expect, test } from "bun:test";
import {
	NormalizeError,
	normalizeChatMeta,
	normalizeCommentAnchor,
	normalizeContainerPlan,
	normalizeCrew,
	normalizeCrewOverride,
	normalizeLifecycle,
	normalizeLinks,
	normalizeNeeds,
	normalizeProgress,
	normalizeReview,
	normalizeTaskAgent,
	tryNormalize,
} from "./index.ts";

// Each normaliser reads today's stored shape and its own output (idempotent), and rejects an unknown version.
const ALL: ((x: unknown) => unknown)[] = [
	normalizeContainerPlan,
	normalizeProgress,
	normalizeLinks,
	normalizeNeeds,
	normalizeReview,
	normalizeTaskAgent,
	normalizeChatMeta,
	normalizeCommentAnchor,
	(x: unknown) => normalizeCrew(x),
	normalizeLifecycle,
];

const progress = {
	state: "working",
	currentPhase: 1,
	updated: "2026-01-01",
	lastAction: "wrote tests",
	phases: [{ title: "Build", steps: [{ n: 1, text: "Write it", status: "done", note: null, commit: "abc123" }] }],
};
const review = { state: "done", agent: "Codex", agentId: "wsa_1", chatId: null, comments: 2, summary: "ok", error: null, at: "2026-01-01T00:00:00Z" };

/** Legacy rows as the columns hold them today, one per shape. */
const LEGACY: [string, (x: unknown) => unknown, unknown][] = [
	["container-plan", normalizeContainerPlan, [{ text: "a", status: "pending" }]],
	["progress", normalizeProgress, progress],
	["links", normalizeLinks, ["blk_1", { kind: "doc", id: "doc_1" }]],
	["needs", normalizeNeeds, { gpu: true }],
	["review", normalizeReview, { ...review, fingerprint: "f" }],
	["task-agent", normalizeTaskAgent, { agentId: "wsa_1", whenFree: true }],
	["chat-meta", normalizeChatMeta, { turnId: "trn_1", attachments: ["a.png"], error: { message: "x", auth: false } }],
	["comment-anchor", normalizeCommentAnchor, { kind: "diff", repo: "web", path: "a.ts", line: 3, side: "new", quote: "x" }],
	["crew", (x) => normalizeCrew(x, "agent_picks"), ["wsa_1", "wsa_2"]],
	["lifecycle", normalizeLifecycle, { readyToMergeAt: "2026-01-02T00:00:00Z", closedAt: null }],
];

describe("every normaliser", () => {
	for (const [shape, normalize, legacy] of LEGACY) {
		test(`${shape}: reads the legacy row, writes v:1, and reads its own output unchanged`, () => {
			const once = normalize(legacy);
			expect(once).toMatchObject({ v: 1 });
			expect(normalize(once)).toEqual(once as never);
			expect(normalize(JSON.parse(JSON.stringify(once)))).toEqual(once as never);
		});
	}
	test("an unknown version is unreadable", () => {
		for (const normalize of ALL) expect(tryNormalize(normalize, { v: 2 }).ok).toBe(false);
	});
});

describe("shapes", () => {
	test("container plan: null is an empty plan; a bad status is unreadable", () => {
		expect(normalizeContainerPlan(null)).toEqual({ v: 1, todos: [] });
		expect(() => normalizeContainerPlan([{ text: "a", status: "nope" }])).toThrow(NormalizeError);
	});

	test("progress, needs, review, task agent: null stays null", () => {
		expect(normalizeProgress(null)).toBeNull();
		expect(normalizeNeeds(null)).toBeNull();
		expect(normalizeReview(null)).toBeNull();
		expect(normalizeTaskAgent(null)).toBeNull();
		expect(normalizeTaskAgent({})).toBeNull();
	});

	test("needs take Need's defaults; review without fingerprint reads with an empty one", () => {
		expect(normalizeNeeds({ gpu: true })).toEqual({ v: 1, desktop: true, gpu: true, why: "" });
		expect(normalizeReview(review)?.fingerprint).toBe("");
	});

	test("task agent: an agent and a rule together is unreadable", () => {
		const r = tryNormalize(normalizeTaskAgent, { agentId: "a", ruleId: "r" });
		expect(r).toMatchObject({ ok: false, shape: "task-agent" });
	});

	test("links: both container columns merge, duplicates dropped", () => {
		expect(normalizeLinks({ links: ["b1", "b1", "b2"], linkedItems: [{ kind: "doc", id: "d" }, { kind: "doc", id: "d", label: "again" }] })).toEqual({
			v: 1,
			blocks: ["b1", "b2"],
			items: [{ kind: "doc", id: "d" }],
		});
		expect(normalizeLinks(null)).toEqual({ v: 1, blocks: [], items: [] });
		expect(() => normalizeLinks("b1")).toThrow(NormalizeError);
		expect(() => normalizeLinks([{ kind: "nope", id: "x" }])).toThrow(NormalizeError);
	});

	test("chat meta: keeps unknown keys, null is {}, a list field that is not a list is unreadable", () => {
		expect(normalizeChatMeta<Record<string, unknown>>({ future: 1 })).toEqual({ v: 1, future: 1 });
		expect(normalizeChatMeta(null)).toEqual({ v: 1 });
		expect(() => normalizeChatMeta({ activity: "x" })).toThrow(NormalizeError);
		expect(() => normalizeChatMeta({ error: "boom" })).toThrow(NormalizeError);
		expect(() => normalizeChatMeta([])).toThrow(NormalizeError);
	});

	test("comment anchor: every kind; missing is unreadable", () => {
		expect(normalizeCommentAnchor({ kind: "block", blockId: "blk1" })).toEqual({ v: 1, kind: "block", blockId: "blk1" });
		expect(normalizeCommentAnchor({ kind: "text", doc: "spec", quote: "q" })).toMatchObject({ v: 1, kind: "text" });
		expect(normalizeCommentAnchor({ kind: "entity", ref: "task:T-1" })).toMatchObject({ v: 1, kind: "entity" });
		expect(() => normalizeCommentAnchor(null)).toThrow(NormalizeError);
		expect(() => normalizeCommentAnchor({ kind: "nope" })).toThrow(NormalizeError);
	});

	test("crew: bare ids take the column's mode (default in order); an override's null stays null", () => {
		expect(normalizeCrew(["a"])).toEqual({ v: 1, agentIds: ["a"], mode: "in_order" });
		expect(normalizeCrew(["a"], "agent_picks")).toEqual({ v: 1, agentIds: ["a"], mode: "agent_picks" });
		expect(normalizeCrew({ agentIds: ["a"], mode: "agent_picks" })).toEqual({ v: 1, agentIds: ["a"], mode: "agent_picks" });
		expect(normalizeCrewOverride(null, "in_order")).toBeNull();
		expect(normalizeCrewOverride(["b"], null)).toEqual({ v: 1, agentIds: ["b"], mode: "in_order" });
		expect(() => normalizeCrew([1])).toThrow(NormalizeError);
	});

	test("lifecycle: legacy readyToMergeAt reads as readyAt; null is all null", () => {
		expect(normalizeLifecycle({ readyToMergeAt: "t" })).toEqual({ v: 1, startedAt: null, readyAt: "t", mergedAt: null, closedAt: null, droppedAt: null });
		expect(normalizeLifecycle(null).closedAt).toBeNull();
	});

	test("tryNormalize rethrows what is not a NormalizeError", () => {
		expect(() =>
			tryNormalize(() => {
				throw new TypeError("bug");
			}, 1),
		).toThrow(TypeError);
	});
});
