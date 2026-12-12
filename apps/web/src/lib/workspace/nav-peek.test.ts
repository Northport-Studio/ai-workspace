// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { NavPeek } from "./nav-peek.svelte.ts";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const row = { view: "tickets/hover", label: "Tickets", href: "/o/w/x/tickets" };
const anchor = {} as HTMLElement;

describe("a sidebar row's peek", () => {
	test("opens after a moment on the row, not on a pass over it", async () => {
		const peek = new NavPeek();
		peek.hover(row, anchor);
		peek.hover(null, null);
		await wait(400);
		expect(peek.shown).toBeNull();
		peek.hover(row, anchor);
		await wait(400);
		expect(peek.shown).toMatchObject({ view: "tickets/hover", label: "Tickets" });
	});

	test("stays while the pointer moves onto it, goes a moment after it leaves", async () => {
		const peek = new NavPeek();
		peek.hover(row, anchor);
		await wait(400);
		peek.hover(null, null);
		peek.hold(true);
		await wait(300);
		expect(peek.shown).not.toBeNull();
		peek.hold(false);
		await wait(300);
		expect(peek.shown).toBeNull();
	});

	test("a drag from it keeps it until the drag ends; Esc (close) ends it at once", async () => {
		const peek = new NavPeek();
		peek.hover(row, anchor);
		await wait(400);
		peek.drag(true);
		peek.hold(false);
		await wait(300);
		expect(peek.shown).not.toBeNull();
		peek.close();
		expect(peek.shown).toBeNull();
	});

	test("moves to the next row at once when one is open, and never opens on a phone", async () => {
		const peek = new NavPeek();
		peek.hover(row, anchor);
		await wait(400);
		peek.hover({ view: "feedback/hover", label: "Feedback" }, anchor);
		expect(peek.shown?.view).toBe("feedback/hover");
		const phone = new NavPeek(() => true);
		phone.hover(row, anchor);
		await wait(400);
		expect(phone.shown).toBeNull();
	});

	test("bar by default; the person's pick is kept per view", () => {
		const peek = new NavPeek();
		expect(peek.mode("tickets/hover")).toBe("bar");
		peek.setMode("tickets/hover", "card");
		expect(peek.mode("tickets/hover")).toBe("card");
		expect(peek.mode("feedback/hover")).toBe("bar");
	});
});
