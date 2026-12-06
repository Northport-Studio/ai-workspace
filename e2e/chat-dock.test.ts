import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, libraryOf, userId } from "./helpers.ts";

/**
 * A conversation docked in the side panel: "Dock beside" in its tab puts it next to the page before (here a doc), and
 * it stays there across a reload. A passage selected in the doc is quoted in the docked chat ("Quote in chat"): the
 * message links to the doc with that passage, and the doc marks it with a pill ("1 in #frontend") that docks the
 * conversation at the message. "Tab" moves it back. A chat's range is chosen in the docked conversation: a start
 * marker on a message, Done, and the chip says what was chosen and its size. At 390px the panel is a sheet.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const WIDE = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const SHOTS = process.env.E2E_JOURNEY_SHOTS ?? join(import.meta.dir, "..", "..", ".yard", "screenshots");
const shot = async (page: Page, name: string) => {
	mkdirSync(SHOTS, { recursive: true });
	await page.screenshot({ path: join(SHOTS, `journey-${name}.png`) });
};
const ws = () => e2e.seeded.workspace!.id;
const at = (path: string) => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}${path}`;
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";

let channel: { id: string };
let docId: string;

/** Drops app items on `target`, as a drag from elsewhere in the app does. */
async function dropItems(target: Locator, items: { type: string; id: string; label: string; source: Record<string, unknown> }[]): Promise<void> {
	await target.evaluate((node, list) => {
		const dt = new DataTransfer();
		dt.setData("application/x-yard-item", JSON.stringify(list));
		const rect = node.getBoundingClientRect();
		const point = { clientX: rect.left + rect.width / 2, clientY: rect.top + Math.min(rect.height / 2, 40) };
		document.body.dispatchEvent(new DragEvent("dragstart", { dataTransfer: dt, bubbles: true, cancelable: true, ...point }));
		for (const type of ["dragenter", "dragover", "drop"]) node.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, ...point }));
	}, items);
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	const hannahId = await userId(e2e, "hannah");
	channel = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws()}/conversations`, { json: { kind: "channel", name: "frontend", members: [hannahId] } });
	for (const body of ["Exports are slow on big docs", "Could we stream them?", "Yes: one page at a time", "I'll try it today"]) await e2e.api("hannah", `/v1/conversations/${channel.id}/messages`, { json: { body } });
	docId = (await libraryOf(e2e)).docs[0]!.id;
}, 180_000);
afterAll(() => e2e?.stop());

describe("a conversation docked beside a page", () => {
	test(
		"docked beside a doc, it quotes a passage; the doc marks it; Tab moves it back",
		journey("chat-dock-quote", () => [alex], async () => {
			await alex.goto(at(`/docs/${docId}`), { waitUntil: "domcontentloaded" });
			await alex.locator(DOC_READY).waitFor(T);
			await alex.goto(at(`/inbox?c=${channel.id}`), { waitUntil: "domcontentloaded" });
			await alex.locator("[data-dock-beside]").click(T);
			const panel = alex.locator("[data-dock='panel']");
			await panel.waitFor(T);
			await panel.locator("[data-docked-message]").nth(3).waitFor(T);
			expect(await panel.locator("h2").innerText()).toBe("#frontend");

			// Docked on the doc, and still after a reload.
			await alex.goto(at(`/docs/${docId}`), { waitUntil: "domcontentloaded" });
			const body = alex.locator(DOC_READY);
			await body.waitFor(T);
			await panel.waitFor(T);
			await alex.reload();
			await body.waitFor(T);
			await panel.waitFor(T);

			// A passage written and selected, quoted in the chat.
			const words = "Exports stream one page at a time";
			await body.click();
			await alex.keyboard.press("Control+End");
			await alex.keyboard.press("Enter");
			await alex.keyboard.type(words);
			await alex.keyboard.press("Shift+Home");
			await alex.locator("[data-selection-quote]").click(T);
			const chip = panel.locator("[data-dock-quote]");
			await chip.waitFor(T);
			expect(await chip.innerText()).toContain(words);
			await panel.locator("[data-message-composer]").fill("Is this what we agreed?");
			await panel.locator("[data-message-composer]").press("Enter");
			await chip.waitFor({ state: "detached", timeout: 20_000 });

			// The message links to the doc with the passage, and the doc marks it.
			type Links = { incoming: { from: { kind: string; key: string }; quote: string | null }[] };
			const links = await until("the message's link to the doc, with its quote", () => e2e.api<Links>("alex", `/v1/workspaces/${ws()}/links?ref=doc:${docId}`), (l) => l.incoming.some((x) => x.from.kind === "conversation-message" && x.quote === words), 20_000);
			const messageKey = links.incoming.find((x) => x.quote === words)!.from.key;
			const passage = body.locator(".discussed-passage");
			await passage.waitFor(T);
			expect(await passage.innerText()).toBe(words);
			const pill = body.locator("[data-discussed-pill]");
			expect(await pill.innerText()).toContain("1 in #frontend");
			const sent = panel.locator(`[data-docked-message="${messageKey.slice("conversation-message:".length)}"]`);
			await sent.waitFor(T);
			expect(await sent.innerText()).toContain("Is this what we agreed?");
			await shot(alex, "chat-dock-quote");

			// The pill docks the conversation at that message; Tab moves it back into a tab.
			await panel.locator("button[aria-label='Close the side panel']").click();
			await panel.waitFor({ state: "detached", timeout: 10_000 });
			await pill.click();
			await sent.waitFor(T);
			await panel.locator("[data-dock-open-tab]").click();
			await until("the conversation in its tab", async () => alex.url(), (url) => url.includes(`/inbox?c=${channel.id}`));
			await panel.waitFor({ state: "detached", timeout: 10_000 });
		}),
		180_000,
	);

	test(
		"a chat's range is chosen in the docked conversation: a start marker, Done, and the chip says what and how much",
		journey("chat-dock-choose", () => [alex], async () => {
			await alex.goto(at(`/docs/${docId}`), { waitUntil: "domcontentloaded" });
			await alex.locator(DOC_READY).waitFor(T);
			const composer = alex.locator("[data-doc-chats] [data-chat-composer-area]").first();
			const box = composer.locator("[data-field='box']").first();
			await composer.waitFor(T);
			await box.waitFor(T);
			await dropItems(box, [{ type: "conversation", id: channel.id, label: "#frontend", source: {} }]);
			const picker = alex.locator("[data-conversation-range]");
			await picker.waitFor(T);
			await picker.locator("[data-range-choice='from']").click();
			await picker.locator("[data-range-in-chat]").click(T);

			const panel = alex.locator("[data-dock='panel']");
			await panel.locator("[data-dock-choosing]").waitFor(T);
			// The second message of the four (the quote's message came after them): it and everything after.
			const second = panel.locator("[data-docked-message]").nth(1);
			await second.getByRole("checkbox").click();
			await panel.locator("[data-range-start]").waitFor(T);
			expect(await panel.locator("[data-range-start]").innerText()).toMatch(/Start here · .+ today/);
			const included = await panel.locator("[data-docked-message][data-included='true']").count();
			expect(included).toBe((await panel.locator("[data-docked-message]").count()) - 1);
			expect(await panel.locator("[data-dock-choosing-size]").innerText()).toMatch(new RegExp(`^From .+ · ${included} messages$`));
			await shot(alex, "chat-dock-choose");

			await panel.locator("[data-dock-choosing-done]").click();
			await panel.locator("[data-dock-choosing]").waitFor({ state: "detached", timeout: 10_000 });
			const chip = composer.locator(`[data-composer-chip='${channel.id}']`);
			await chip.waitFor(T);
			expect(await chip.innerText()).toMatch(new RegExp(`#frontend · from .+ · ${included} messages`));
		}),
		180_000,
	);

	test(
		"the chat button lists open projects, people and groups; a group opens as a box bottom right that stays after a reload",
		journey("chat-boxes", () => [alex], async () => {
			// The conversation the tests above docked beside the page goes, so the project is wide enough for its chat at the bottom.
			await alex.evaluate((key) => localStorage.removeItem(key), `yard.dock.${ws()}`);
			await alex.goto(at(`/c/${e2e.seeded.container!.slug}`), { waitUntil: "domcontentloaded" });
			await alex.locator("[data-chat-side='bottom'][data-chat-docked]").waitFor(T);
			await alex.locator("[data-chat-button]").click(T);
			const list = alex.locator("[data-chat-list]");
			await list.waitFor(T);
			// The project open in the tab strip is listed; pressing it brings its pane (here the only one) back.
			await list.locator(`[data-chat-list-project='${e2e.seeded.container!.slug}']`).waitFor(T);
			await list.locator(`[data-chat-list-conversation='${channel.id}']`).waitFor(T);
			expect(await list.innerText()).toContain("#frontend");
			await shot(alex, "chat-list-button");

			await list.locator(`[data-chat-list-conversation='${channel.id}']`).click();
			const box = alex.locator(`[data-chat-box='${channel.id}']`);
			await box.waitFor(T);
			await list.waitFor({ state: "detached", timeout: 10_000 });
			await until("its messages", () => box.locator("[data-chat-box-messages]").innerText(), (text) => text.includes("I'll try it today"), 20_000);
			// Bottom right, clear of the window's edges.
			const rect = (await box.boundingBox())!;
			expect(rect.x + rect.width).toBeLessThanOrEqual(WIDE.width);
			expect(rect.y + rect.height).toBeLessThanOrEqual(WIDE.height);
			await shot(alex, "chat-box");

			// Sent from the box, it is in the conversation.
			await box.locator("[data-message-composer]").fill("From the box");
			await box.locator("[data-message-composer]").press("Enter");
			await until("the message sent", () => box.locator("[data-chat-box-messages]").innerText(), (text) => text.includes("From the box"), 20_000);

			// Still there after a reload; minimised it is a tab, which opens it again; closed it is gone.
			await alex.reload();
			await box.waitFor(T);
			await box.getByRole("button", { name: "Minimise", exact: true }).click();
			const tab = alex.locator(`[data-chat-box-tab='${channel.id}']`);
			await tab.waitFor(T);
			await tab.locator("button").first().click();
			await box.waitFor(T);
			await box.locator("[data-chat-box-close]").click();
			await box.waitFor({ state: "detached", timeout: 10_000 });
		}),
		180_000,
	);

	test(
		"at 390px the docked conversation is a sheet",
		journey("chat-dock-phone", () => [alex], async () => {
			await alex.evaluate(([key, id]) => localStorage.setItem(key, id), [`yard.dock.${ws()}`, channel.id] as const);
			await alex.setViewportSize(PHONE);
			await alex.goto(at(`/docs/${docId}`), { waitUntil: "domcontentloaded" });
			const sheet = alex.locator("[data-dock='sheet']");
			await sheet.waitFor(T);
			await sheet.locator("[data-docked-message]").first().waitFor(T);
			const box = (await sheet.boundingBox())!;
			expect(box.width).toBeLessThanOrEqual(PHONE.width);
			expect(await alex.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
			await shot(alex, "chat-dock-phone");
			await alex.setViewportSize(WIDE);
		}),
		120_000,
	);
});
