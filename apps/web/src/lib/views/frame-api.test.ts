// @ts-expect-error The web app's TypeScript program does not load bun's types; bun runs this file.
import { afterEach, describe, expect, test } from "bun:test";
import { frameApi, type FrameApiInput } from "./frame-api.ts";
import type { FrameTicket } from "./frame-ticket.svelte.ts";

/** A ticket host that says which of its tools ran. */
function host(ran: string[]): FrameTicket {
	const note = (name: string) => async () => {
		ran.push(name);
		return null;
	};
	return { start: note("start"), pick: note("pick"), attachFile: note("attachFile"), doc: note("doc"), reply: note("reply") } as unknown as FrameTicket;
}

function apiFor(needs: string[], ran: string[]) {
	const input = { workspaceId: "w_1", mod: "tickets", needs: () => needs, actions: {}, me: () => null, open: () => {}, ticket: host(ran) } as unknown as FrameApiInput;
	return frameApi(input);
}

const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
function clicking(active: boolean) {
	Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userActivation: { isActive: active } } });
}
afterEach(() => {
	if (original) Object.defineProperty(globalThis, "navigator", original);
	else delete (globalThis as { navigator?: unknown }).navigator;
});

const el = {} as never;
const reply = { to: "Claude Code", placeholder: "Reply" };

describe("frame ticket tools", () => {
	test("each is refused when the mod does not list its need", async () => {
		clicking(true);
		const ran: string[] = [];
		const yard = apiFor([], ran);
		await expect(yard.start!({ text: "x" } as never)).rejects.toThrow("core.task.start");
		await expect(yard.attachFile!(new Blob(["x"]), "a.txt")).rejects.toThrow("core.task.attach");
		await expect(yard.doc!("task:t_1", el, () => {})).rejects.toThrow("core.task.set");
		await expect(yard.reply!("c_1", reply, el, () => {})).rejects.toThrow("core.project.reply");
		expect(ran).toEqual([]);
	});

	test("start and pick open only right after a click; the rest need none", async () => {
		clicking(false);
		const ran: string[] = [];
		const yard = apiFor(["core.task.start", "core.task.attach", "core.task.set", "core.project.reply"], ran);
		await expect(yard.start!({ text: "x" } as never)).rejects.toThrow("click");
		await expect(yard.pick!({ title: "Add" })).rejects.toThrow("click");
		await yard.attachFile!(new Blob(["x"]), "a.txt");
		await yard.doc!("task:t_1", el, () => {});
		await yard.reply!("c_1", reply, el, () => {});
		expect(ran).toEqual(["attachFile", "doc", "reply"]);

		clicking(true);
		await yard.start!({ text: "x" } as never);
		await yard.pick!({ title: "Add" });
		expect(ran).toEqual(["attachFile", "doc", "reply", "start", "pick"]);
	});
});
