// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { CommentAnchor, CommentThread, PrototypeAgentResult } from "@yard/shared/contract";
import { PROTO_SCHEMA, type ProtoClip, type ProtoRound, type PrototypeManifestV2 } from "@yard/shared/objects";
import type { ObjectCommentsClient } from "#lib/comments/object-comments.svelte.ts";
import type { ProtoReviewClient, ReviewPlayer } from "./proto-review.svelte.ts";

const { ObjectComments } = await import("#lib/comments/object-comments.svelte.ts");
const { notesOf, ProtoReview, roundRows, screenChanges } = await import("./proto-review.svelte.ts");

const clip = (id: string, src: string, startMs: number, durationMs: number): ProtoClip => ({ id, kind: "image", src, name: id, startMs, durationMs });
const round = (n: number, clips: ProtoClip[]): ProtoRound => ({ round: n, tracks: [{ id: "screen", kind: "screen", clips }] });
const R1 = round(1, [clip("welcome", "r1/welcome.png", 0, 4000), clip("pick", "r1/pick.png", 4000, 4000)]);
const R2 = round(2, [clip("welcome", "r2/welcome.png", 0, 4000), clip("done", "r2/done.png", 4000, 6000)]);
const manifest: PrototypeManifestV2 = { schema: PROTO_SCHEMA, title: "Onboarding", sources: { files: [], urls: [], blocks: [] }, rounds: [R1, R2] };

let seq = 0;
const thread = (anchor: CommentAnchor, body: string, resolved = false): CommentThread => ({
	id: `cth_${++seq}`,
	workspaceId: "prj_1",
	containerId: null,
	objectId: "obj_proto",
	anchor,
	resolved,
	resolvedBy: null,
	createdAt: new Date(2026, 11, 1, 0, seq).toISOString(),
	comments: [{ id: `cmt_${seq}`, author: { id: "u1", name: "Ada" }, body, createdAt: "", editedAt: null, deleted: false, attachments: [] }],
	sent: null,
});

function commentsClient(initial: CommentThread[]) {
	let threads = [...initial];
	const started: CommentAnchor[] = [];
	const client: ObjectCommentsClient = {
		list: async () => ({ threads, objectId: "obj_proto", projectId: "prj_1" }),
		start: async (_id, body) => {
			started.push(body.anchor);
			const t = thread(body.anchor, body.body);
			threads = [t, ...threads];
			return t;
		},
		reply: async (id) => threads.find((t) => t.id === id)!,
		resolve: async (id, resolved) => ({ ...threads.find((t) => t.id === id)!, resolved }),
		remove: async () => {},
		subscribe: () => () => {},
	};
	return { client, started };
}

function player(r: ProtoRound): ReviewPlayer & { seeks: number[] } {
	const seeks: number[] = [];
	return { round: r, t: 2500, duration: 10_000, screen: r.tracks[0]!.clips[0]!, seek: (ms) => seeks.push(ms), pause: () => {}, seeks };
}

const result = (key: string): PrototypeAgentResult => ({ item: { itemId: "itm_1", key, title: "Refine", started: false, notStarted: { code: "runner_offline", message: "The computer is offline" } } as never, round: 2, comments: 1 });

describe("the round's comments", () => {
	test("time and pins of the round, numbered in time order; no round counts in every round; resolved hidden", () => {
		const a = thread({ kind: "time", at: 6, round: 2 }, "Slower here");
		const b = thread({ kind: "frame", frameId: "welcome", x: 0.4, y: 0.8, at: 1, round: 2 }, "Bigger button");
		const c = thread({ kind: "time", at: 3, round: 1 }, "Old round");
		const d = thread({ kind: "time", at: 2 }, "Any round");
		const e = thread({ kind: "time", at: 0.5, round: 2 }, "Done", true);
		const notes = notesOf([a, b, c, d, e], 2);
		expect(notes.map((n) => [n.n, n.kind, n.text])).toEqual([
			[1, "pin", "Bigger button"],
			[2, "time", "Any round"],
			[3, "time", "Slower here"],
		]);
		expect(notes[0]!.x).toBe(0.4);
		expect(notesOf([a, e], 2, true).map((n) => n.text)).toEqual(["Done", "Slower here"]);
	});

	test("screens against the round before: added, changed, removed", () => {
		expect(screenChanges(R1, R2)).toEqual([
			{ st: "m", name: "welcome", id: "welcome" },
			{ st: "a", name: "done", id: "done" },
			{ st: "d", name: "pick", id: "pick" },
		]);
		expect(screenChanges(null, R1).map((c) => c.st)).toEqual(["a", "a"]);
	});

	test("rounds newest first with screens, length and their own comments", () => {
		const rows = roundRows(manifest, [thread({ kind: "time", at: 1, round: 2 }, "x"), thread({ kind: "time", at: 1 }, "y")]);
		expect(rows.map((r) => [r.round, r.screens, r.durationMs, r.comments])).toEqual([
			[2, 2, 10_000, 1],
			[1, 2, 8000, 0],
		]);
		expect(roundRows(null, [])).toEqual([]);
	});
});

describe("ProtoReview", () => {
	test("comment at the playhead, place a pin, markers, go to a comment", async () => {
		const api = commentsClient([thread({ kind: "time", at: 5, round: 2 }, "Here")]);
		const p = player(R2);
		const review = new ProtoReview(p, () => manifest, { refine: async () => result("P-1"), implement: async () => result("P-2"), pinsToItems: async () => [] }, new ObjectComments(api.client));
		await review.load("obj_proto");
		expect(review.enabled).toBe(true);
		expect(review.markers).toEqual([{ id: review.notes[0]!.thread.id, n: 1, x: 50, label: "1. Here" }]);

		review.comments.setDraft("new:time", "Too fast");
		expect(await review.commentNow()).toBe(true);
		expect(api.started.at(-1)).toEqual({ kind: "time", at: 2.5, round: 2 });

		review.present(true);
		review.setPinning(true);
		review.dropPin(1.4, 0.25);
		expect(review.pending).toEqual({ frameId: "welcome", x: 1, y: 0.25, at: 2.5 });
		review.comments.setDraft("new:pin", "Move this");
		expect(await review.savePin()).toBe(true);
		expect(api.started.at(-1)).toEqual({ kind: "frame", frameId: "welcome", x: 1, y: 0.25, at: 2.5, round: 2 });
		expect(review.pending).toBeNull();
		expect(review.pins.map((n) => n.text)).toEqual(["Move this"]);

		const here = review.notes.find((n) => n.text === "Here")!;
		review.go(here.thread.id);
		expect(p.seeks).toEqual([5000]);
		expect(review.comments.focused).toBe(here.thread.id);
	});

	test("Refine and Implement send the round and the words; pins → items sends the picks", async () => {
		const asked: string[] = [];
		const client: ProtoReviewClient = {
			refine: async (id, body) => (asked.push(`refine ${id} ${JSON.stringify(body)}`), result("P-7")),
			implement: async (id, body) => (asked.push(`implement ${id} ${JSON.stringify(body)}`), result("P-8")),
			pinsToItems: async (id, ids) => (asked.push(`items ${id} ${ids.join(",")}`), ids.map((threadId, i) => ({ threadId, itemId: `itm_${i}`, key: `P-${i + 10}`, title: "t", existing: false }))),
		};
		const api = commentsClient([thread({ kind: "time", at: 1, round: 2 }, "a"), thread({ kind: "frame", frameId: "welcome", x: 0.1, y: 0.1, round: 2 }, "b")]);
		const review = new ProtoReview(player(R2), () => manifest, client, new ObjectComments(api.client));
		await review.load("obj_proto");

		review.prompt = "Tighter";
		expect(await review.ask("refine")).toBe(true);
		expect(review.started?.kind).toBe("refine");
		expect(review.prompt).toBe("");
		expect(await review.ask("implement")).toBe(true);
		expect(asked).toEqual([`refine obj_proto {"round":2,"prompt":"Tighter"}`, `implement obj_proto {"round":2}`]);

		review.pickAll(true);
		expect(review.picked.length).toBe(2);
		expect(await review.makeItems()).toBe(true);
		expect(review.made.map((m) => m.key)).toEqual(["P-10", "P-11"]);
		expect(review.picked).toEqual([]);
	});

	test("a canvas block (no object) takes no comments and asks nothing", async () => {
		const review = new ProtoReview(player(R1), () => manifest, { refine: async () => result("x"), implement: async () => result("x"), pinsToItems: async () => [] }, new ObjectComments(commentsClient([]).client));
		await review.load(null);
		expect(review.enabled).toBe(false);
		expect(await review.ask("refine")).toBe(false);
		expect(await review.makeItems()).toBe(false);
	});

	test("Changes: what the round says, else its screens against the round before", () => {
		const said = { ...R2, changes: { changed: [{ what: "Bigger button", why: "It was hard to find" }], untouched: [] } } as ProtoRound;
		const review = new ProtoReview(player(said), () => ({ ...manifest, rounds: [R1, said] }), undefined, new ObjectComments(commentsClient([]).client));
		expect(review.changes.said?.changed[0]?.what).toBe("Bigger button");
		expect(review.changes.screens.map((s) => s.st)).toEqual(["m", "a", "d"]);
	});
});
