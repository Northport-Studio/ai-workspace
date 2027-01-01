// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { DragItem } from "@yard/shared/ui/dnd/item.ts";
import { UndoSystem } from "#lib/undo/undo.svelte.ts";
import { DragLink, linkBodies, linkRefusal, type LinkApi, type LinkBody } from "./drag-link.svelte.ts";

const file = (path: string): DragItem => ({ type: "file", id: path, label: path.split("/").pop() ?? path, source: { path } });
const doc = (id: string): DragItem => ({ type: "doc", id, label: id, source: {} });
const text: DragItem = { type: "text", id: "t1", label: "Some words", source: {} };

function fakeApi() {
	const made: (LinkBody & { id: string; ws: string })[] = [];
	const removed: string[] = [];
	let n = 0;
	const api: LinkApi = {
		async create(ws, body) {
			const id = `lnk_${++n}`;
			made.push({ ...body, id, ws });
			return { id };
		},
		async remove(id) {
			removed.push(id);
		},
	};
	return { api, made, removed };
}

describe("linkBodies", () => {
	test("one body per thing, once, never to the target itself", () => {
		const bodies = linkBodies("doc:doc_a", [doc("doc_b"), doc("doc_b"), doc("doc_a"), text]);
		expect(bodies).toEqual([{ to: "doc:doc_a", thing: "doc:doc_b" }]);
	});

	test("a file is linked by its key", () => {
		const [body] = linkBodies("doc:doc_a", [file("uploads/b.pdf")]);
		expect(body?.to).toBe("doc:doc_a");
		expect(body?.thing.startsWith("file:")).toBe(true);
	});

	test("refusals say why", () => {
		expect(linkRefusal("doc:doc_a", [doc("doc_a")])).toBe("A thing cannot be linked to itself");
		expect(linkRefusal("doc:doc_a", [text])).toBe("Only things of the workspace can be linked");
		expect(linkRefusal("doc:doc_a", [doc("doc_b")])).toBeNull();
	});
});

describe("DragLink", () => {
	test("a link goes on the undo stack: Undo deletes it, Redo makes it again", async () => {
		const { api, made, removed } = fakeApi();
		const undo = new UndoSystem();
		const drag = new DragLink(api, undo, null, () => "ws_1");
		expect(await drag.link("ws_1", linkBodies("doc:doc_a", [doc("doc_b")]), "Plan")).toBe(1);
		expect(made).toHaveLength(1);
		expect(made[0]).toMatchObject({ ws: "ws_1", to: "doc:doc_a", thing: "doc:doc_b" });
		expect(undo.stack.canUndo).toBe(true);
		expect(await undo.undo()).toBe(true);
		expect(removed).toEqual(["lnk_1"]);
		expect(await undo.redo()).toBe(true);
		expect(made).toHaveLength(2);
		// The redone link has a new id: the next Undo deletes that one.
		await undo.undo();
		expect(removed).toEqual(["lnk_1", "lnk_2"]);
	});

	test("a failed link is not undoable and says so", async () => {
		const shown: string[] = [];
		const api: LinkApi = { create: () => Promise.reject(new Error("no access")), remove: async () => {} };
		const undo = new UndoSystem();
		const drag = new DragLink(api, undo, { show: (t) => void shown.push(t) });
		expect(await drag.link("ws_1", [{ to: "doc:a", thing: "doc:b" }], "A")).toBe(0);
		expect(undo.stack.canUndo).toBe(false);
		expect(shown).toEqual(["Could not link: no access"]);
	});

	test("Link to… links the subject to the choice and closes", async () => {
		const { api, made } = fakeApi();
		const drag = new DragLink(api, new UndoSystem());
		const off = drag.setSubject({ workspace: "ws_2", key: "item:ENG-1", title: "ENG-1", candidates: () => [] });
		drag.pick(true);
		await drag.linkTo("doc:doc_a", "Plan");
		expect(made[0]).toMatchObject({ ws: "ws_2", to: "doc:doc_a", thing: "item:ENG-1" });
		expect(drag.picking).toBe(false);
		off();
		expect(drag.subject).toBeNull();
	});
});
