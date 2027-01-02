// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { CommentAnchor, CommentThread, PrototypeAgentResult } from "@yard/shared/contract";
import { PROTO_SCHEMA, type ProtoClip, type ProtoRound, type PrototypeManifestV2 } from "@yard/shared/objects";
import type { ObjectCommentsClient } from "#lib/comments/object-comments.svelte.ts";
import type { ProtoReviewClient } from "./proto-review.svelte.ts";
import { ViewerState } from "./viewer.svelte.ts";

const { ObjectComments } = await import("#lib/comments/object-comments.svelte.ts");
const { notesOf, PLACED, ProtoReview, roundRows, screenChanges, WHOLE } = await import("./proto-review.svelte.ts");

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

/** A viewer on `r`'s first item, with no files to read. */
function viewerOn(r: ProtoRound) {
	const viewer = new ViewerState(() => null);
	viewer.open({ ...manifest, rounds: manifest.rounds.map((x) => (x.round === r.round ? r : x)) }, { round: r.round });
	return viewer;
}

const result = (key: string): PrototypeAgentResult => ({ item: { itemId: "itm_1", key, title: "Refine", started: false, notStarted: { code: "runner_offline", message: "The computer is offline" } } as never, round: 2, comments: 1 });

describe("the round's comments", () => {
	test("points, areas and whole items of the round, numbered as written; an older one on a moment is on the screen of it", () => {
		const a = thread({ kind: "time", at: 6, round: 2 }, "Slower here");
		const done = thread({ kind: "frame", frameId: "welcome", round: 2 }, "Done", true);
		const b = thread({ kind: "frame", frameId: "welcome", x: 0.4, y: 0.8, at: 1, round: 2 }, "Bigger button");
		const c = thread({ kind: "frame", frameId: "done", x: 0.1, y: 0.2, w: 0.3, h: 0.4, round: 2 }, "This part");
		const other = thread({ kind: "time", at: 3, round: 1 }, "Old round");
		const any = thread({ kind: "frame", frameId: "welcome" }, "Any round");
		// The newest come first from the API; a resolved one keeps its number, so the others keep theirs.
		const notes = notesOf([any, other, c, b, done, a], R2);
		expect(notes.map((n) => [n.n, n.itemId, n.text])).toEqual([
			[1, "done", "Slower here"],
			[3, "welcome", "Bigger button"],
			[4, "done", "This part"],
			[5, "welcome", "Any round"],
		]);
		expect(notes.map((n) => n.area)).toEqual([null, { x: 0.4, y: 0.8 }, { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, null]);
		expect(notesOf([a, done], R2, true).map((n) => n.text)).toEqual(["Slower here", "Done"]);
	});

	test("screens against the round before: added, changed, removed", () => {
		expect(screenChanges(R1, R2)).toEqual([
			{ st: "m", name: "welcome", id: "welcome" },
			{ st: "a", name: "done", id: "done" },
			{ st: "d", name: "pick", id: "pick" },
		]);
		expect(screenChanges(null, R1).map((c) => c.st)).toEqual(["a", "a"]);
	});

	test("rounds newest first with screens and their own open comments", () => {
		const rows = roundRows(manifest, [thread({ kind: "time", at: 1, round: 2 }, "x"), thread({ kind: "time", at: 1 }, "y"), thread({ kind: "time", at: 1, round: 2 }, "z", true)]);
		expect(rows.map((r) => [r.round, r.screens, r.comments])).toEqual([
			[2, 2, 1],
			[1, 2, 0],
		]);
		expect(roundRows(null, [])).toEqual([]);
	});
});

describe("ProtoReview", () => {
	test("a comment on the whole item, a point and an area; Esc leaves in steps; going to one of another round opens it", async () => {
		const api = commentsClient([thread({ kind: "frame", frameId: "pick", x: 0.5, y: 0.5, round: 1 }, "Before")]);
		const viewer = viewerOn(R2);
		const review = new ProtoReview(viewer, () => manifest, { refine: async () => result("P-1"), implement: async () => result("P-2"), pinsToItems: async () => [] }, new ObjectComments(api.client));
		await review.load("obj_proto");
		expect(review.enabled).toBe(true);

		review.comments.setDraft(WHOLE, "Too busy");
		expect(await review.saveWhole()).toBe(true);
		expect(api.started.at(-1)).toEqual({ kind: "frame", frameId: "welcome", round: 2 });

		review.place({ x: 0.1, y: 0.1 });
		expect(review.pending).toBeNull(); // not in Comment mode
		review.setCommenting(true);
		review.place({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
		review.comments.setDraft(PLACED, "Move this");
		expect(await review.savePlaced()).toBe(true);
		expect(api.started.at(-1)).toEqual({ kind: "frame", frameId: "welcome", x: 0.1, y: 0.2, w: 0.3, h: 0.4, round: 2 });
		expect(review.pinsOn("welcome").map((n) => n.text)).toEqual(["Move this"]);
		expect(review.countOf).toEqual({ welcome: 2 });

		review.place({ x: 0.5, y: 0.5 });
		expect(review.escape()).toBe(true);
		expect([review.pending, review.commenting]).toEqual([null, true]);
		expect(review.escape()).toBe(true);
		expect(review.commenting).toBe(false);
		expect(review.escape()).toBe(false);

		const before = review.comments.threads.find((t) => t.comments[0]!.body === "Before")!;
		review.go(before.id);
		expect([viewer.round!.round, viewer.item!.id]).toEqual([1, "pick"]);
		expect(review.comments.focused).toBe(before.id);
	});

	test("Refine and Implement send the round and the words; an item is made of a comment", async () => {
		const asked: string[] = [];
		const client: ProtoReviewClient = {
			refine: async (id, body) => (asked.push(`refine ${id} ${JSON.stringify(body)}`), result("P-7")),
			implement: async (id, body) => (asked.push(`implement ${id} ${JSON.stringify(body)}`), result("P-8")),
			pinsToItems: async (id, ids) => (asked.push(`items ${id} ${ids.join(",")}`), ids.map((threadId, i) => ({ threadId, itemId: `itm_${i}`, key: `P-${i + 10}`, title: "t", existing: false }))),
		};
		const api = commentsClient([thread({ kind: "time", at: 1, round: 2 }, "a"), thread({ kind: "frame", frameId: "welcome", x: 0.1, y: 0.1, round: 2 }, "b")]);
		const review = new ProtoReview(viewerOn(R2), () => manifest, client, new ObjectComments(api.client));
		await review.load("obj_proto");

		review.prompt = "Tighter";
		expect(await review.ask("refine")).toBe(true);
		expect(review.started?.kind).toBe("refine");
		expect(review.prompt).toBe("");
		expect(await review.ask("implement")).toBe(true);
		expect(asked).toEqual([`refine obj_proto {"round":2,"prompt":"Tighter"}`, `implement obj_proto {"round":2}`]);

		const id = review.notes[0]!.thread.id;
		expect(await review.makeItem(id)).toBe(true);
		expect(review.made).toEqual({ [id]: "P-10" });
		// Opened again, the thread itself says which item was made of it.
		const said = thread({ kind: "frame", frameId: "welcome", round: 2 }, "Bigger");
		said.comments.push({ ...said.comments[0]!, id: "cmt_made", body: "Made P-12: Bigger" });
		const later = new ProtoReview(viewerOn(R2), () => manifest, client, new ObjectComments(commentsClient([said]).client));
		await later.load("obj_proto");
		expect(later.made).toEqual({ [said.id]: "P-12" });
	});

	test("a prototype made before bundles (no object) takes no comments and asks nothing", async () => {
		const review = new ProtoReview(viewerOn(R1), () => manifest, { refine: async () => result("x"), implement: async () => result("x"), pinsToItems: async () => [] }, new ObjectComments(commentsClient([]).client));
		await review.load(null);
		expect(review.enabled).toBe(false);
		expect(await review.ask("refine")).toBe(false);
		expect(await review.makeItem("cth_1")).toBe(false);
	});

	test("Changes: what the round says, else its screens against the round before", () => {
		const said = { ...R2, changes: { changed: [{ what: "Bigger button", why: "It was hard to find" }], untouched: [] } } as ProtoRound;
		const review = new ProtoReview(viewerOn(said), () => ({ ...manifest, rounds: [R1, said] }), undefined, new ObjectComments(commentsClient([]).client));
		expect(review.changes.said?.changed[0]?.what).toBe("Bigger button");
		expect(review.changes.screens.map((s) => s.st)).toEqual(["m", "a", "d"]);
	});
});
