// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { CANVAS_DELETE_BODY, CanvasDeleteConfirm, type CanvasDeleteSession } from "./canvas-delete.svelte.ts";

function fakeSession(remove: (id: string) => Promise<void> = async () => {}) {
	const toasts: { text: string; tone?: string }[] = [];
	const removed: string[] = [];
	const session = {
		canvasDelete: null as CanvasDeleteSession["canvasDelete"],
		toast: (text: string, tone?: "default" | "error") => void toasts.push({ text, tone }),
		sheets: {
			remove: async (id: string) => {
				removed.push(id);
				await remove(id);
			},
		},
	} as CanvasDeleteSession;
	return { session, toasts, removed };
}

describe("CanvasDeleteConfirm", () => {
	test("asks nothing until a canvas's Delete… is chosen, then names it", () => {
		const { session } = fakeSession();
		const confirm = new CanvasDeleteConfirm(() => session);
		expect(confirm.current).toBeNull();
		session.canvasDelete = { id: "s1", title: "Roadmap" };
		expect(confirm.current).toEqual({ title: 'Delete "Roadmap"?', body: CANVAS_DELETE_BODY, confirmLabel: "Delete canvas" });
	});

	test("confirming deletes the canvas, closes the confirm and says so", async () => {
		const { session, toasts, removed } = fakeSession();
		const confirm = new CanvasDeleteConfirm(() => session);
		session.canvasDelete = { id: "s1", title: "Roadmap" };
		await confirm.confirm();
		expect(removed).toEqual(["s1"]);
		expect(session.canvasDelete).toBeNull();
		expect(confirm.removing).toBe(false);
		expect(toasts).toEqual([{ text: 'Deleted "Roadmap"', tone: undefined }]);
	});

	test("a refusal keeps the confirm open and shows the reason", async () => {
		const { session, toasts } = fakeSession(async () => {
			throw new Error("You cannot delete this canvas.");
		});
		const confirm = new CanvasDeleteConfirm(() => session);
		session.canvasDelete = { id: "s1", title: "Roadmap" };
		await confirm.confirm();
		expect(session.canvasDelete?.id).toBe("s1");
		expect(confirm.removing).toBe(false);
		expect(toasts).toEqual([{ text: "You cannot delete this canvas.", tone: "error" }]);
	});

	test("Cancel closes it without deleting", async () => {
		const { session, removed } = fakeSession();
		const confirm = new CanvasDeleteConfirm(() => session);
		session.canvasDelete = { id: "s1", title: "Roadmap" };
		confirm.cancel();
		expect(confirm.current).toBeNull();
		await confirm.confirm();
		expect(removed).toEqual([]);
	});
});
