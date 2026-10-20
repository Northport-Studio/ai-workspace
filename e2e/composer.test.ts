import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { dock, journey, keepShot, openDoc, workMode } from "./helpers.ts";

/**
 * The work composer over a doc: the floating "Start work" button opens it (the dock), with nothing in its context
 * until the doc is added; its button is greyed out with nothing to send; Ask answers in the doc's chat column with the
 * doc as its context, in a new chat rather than the one that is open, and Work opens a tab of its own; Attach offers its ways in and an
 * attached file goes with the message; offline, the message waits as a draft and goes when the connection is back;
 * Prototype mode's Specify reaches the agent's message and starts from nothing the next time.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const composer = () => dock(alex);
const text = () => composer().locator("[data-composer-text]");
const send = () => composer().locator("[data-composer-submit]");
type Msg = { role: string; text: string; context?: { id: string; type?: string; title?: string }[]; attachments?: string[] };
type Chat = { id: string; docId: string | null; sheetId: string | null; scope: string; title: string | null; messages: number; blockId: string | null };
const chats = () => e2e.api<{ chats: Chat[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/chats`).then((r) => r.chats);

/** The dock, open: from the doc's floating "Start work" (or its pill while minimised). */
async function openComposer(): Promise<void> {
	if (await alex.locator("[data-work-dock='open']").count()) return;
	await alex.locator("[data-start-work]").first().click();
	await composer().waitFor(T);
}

/** "Add this doc" in the dock's banner, when the doc is not in its context yet. */
async function addThisDoc(): Promise<void> {
	await openComposer();
	const add = alex.locator("[data-work-dock='open'] [data-work-dock-add-doc]");
	if (await add.count()) await add.click();
	await composer().locator("[data-composer-chip^='doc:']").waitFor(T);
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await openDoc(alex);
}, 180_000);
afterAll(() => e2e?.stop());

describe("composer", () => {
	test(
		"the doc's Start work opens the dock with nothing in its context; its button is greyed out with nothing to send; Ask can go with the doc added",
		journey("composer-empty", () => [alex], async () => {
			await openComposer();
			expect(await composer().locator("[data-composer-chip]").count()).toBe(0);
			await send().waitFor(T);
			expect(await send().isDisabled()).toBe(true);
			await workMode(composer(), "ask");
			expect((await send().innerText()).trim()).toMatch(/^Ask/);
			expect(await send().isDisabled()).toBe(true);
			// Ask about the doc alone: once it is in the context, there is something to ask about.
			await addThisDoc();
			expect(await send().isDisabled()).toBe(false);
		}),
	);

	test(
		"Ask answers in a chat on the doc, with the doc as its context",
		journey("composer-ask", () => [alex], async () => {
			await addThisDoc();
			await workMode(composer(), "ask");
			await text().fill("@@sleep 1500\n@@say Sam gathers for a week.");
			await send().click();
			// Sent: the dock closes, and the answer comes in the doc's chat column.
			await alex.locator("[data-work-dock='open']").waitFor({ state: "detached", ...T });
			await until("the answer is in", () => alex.locator("[data-doc-chats] :text('Sam gathers for a week.')").count(), (n) => n > 0, 30_000);
			const chat = (await chats()).find((c) => c.messages > 0 && !c.blockId);
			expect(chat?.docId).toMatch(/^doc_/);
			// A doc of the workspace's own: the chat is the doc's, kept with no sheet.
			expect(chat).toMatchObject({ scope: "doc", sheetId: null });
			const full = await e2e.api<{ messages: Msg[] }>("alex", `/v1/chats/${chat!.id}`);
			const asked = full.messages.find((m) => m.role === "user")!;
			// The doc went as a doc: what the chip listed.
			expect(asked.context?.some((c) => c.type === "doc")).toBe(true);
			await keepShot(alex, "composer-ask");
		}),
	);

	test(
		"Ask starts a chat of its own instead of going on in the tab that is open; Work opens a new tab of its own",
		journey("composer-tabs", () => [alex], async () => {
			const active = () => alex.locator("[data-doc-chats] [data-chat-tab][aria-selected='true']").getAttribute("data-chat-tab");
			const tabs = () => alex.locator("[data-doc-chats] [data-chat-tab]").count();
			// The chat the last journey asked in, with its answer.
			const first = await active();
			expect(first).toMatch(/^chat:/);
			const count = await tabs();
			await addThisDoc();
			await workMode(composer(), "ask");
			await text().fill("@@say A chat of its own.");
			await send().click();
			const asked = await until("Ask opens a new chat", active, (key) => !!key && key !== first && key.startsWith("chat:"), 30_000);
			await until("the answer is in", () => alex.locator("[data-doc-chats] :text('A chat of its own.')").count(), (n) => n > 0, 30_000);
			expect(await tabs()).toBe(count + 1);
			await openComposer();
			await workMode(composer(), "work");
			expect((await send().innerText()).trim()).toMatch(/^Start work/);
			await text().fill("Add a CSV export to the pricing table");
			await send().click();
			await until("Work opens its own tab", active, (key) => !!key && key !== asked && key.startsWith("project:"), 30_000);
			expect(await tabs()).toBe(count + 2);
		}),
	);

	test(
		"Attach offers its ways in; an attached file goes with the message",
		journey("composer-attach", () => [alex], async () => {
			await addThisDoc();
			await workMode(composer(), "ask");
			await composer().locator("[data-composer-attach]").click();
			const from = await alex.locator("[data-attach-from]").evaluateAll((els) => els.map((el) => el.getAttribute("data-attach-from")));
			expect(from).toEqual(["device", "workspace", "board", "repo", "screenshot"]);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-attach-from]").first().waitFor({ state: "detached", ...T });
			await openComposer();
			await composer().locator("input[data-composer-picker]").setInputFiles([{ name: "pricing-tiers.csv", mimeType: "text/csv", buffer: Buffer.from("tier,price\nfree,0\n") }]);
			await composer().locator("[data-attachment='pricing-tiers.csv'][data-attachment-state='ready']").waitFor(T);
			await text().fill("@@say Thanks for the tiers.");
			expect(await send().isDisabled()).toBe(false);
			await send().click();
			await until("the answer is in", () => alex.locator("[data-doc-chats] :text('Thanks for the tiers.')").count(), (n) => n > 0, 30_000);
			// The message carries the file: uploaded to the workspace, by its path.
			const sent = await until(
				"the message has the file",
				async () => {
					for (const chat of await chats()) {
						const full = await e2e.api<{ messages: Msg[] }>("alex", `/v1/chats/${chat.id}`);
						const message = full.messages.find((m) => m.role === "user" && m.text.includes("Thanks for the tiers."));
						if (message) return message;
					}
					return null;
				},
				(message) => !!message,
				15_000,
			);
			expect(sent!.attachments?.some((path) => path.endsWith("pricing-tiers.csv"))).toBe(true);
		}),
	);

	test(
		"offline, the message is kept as a draft, and it is sent when the connection is back",
		journey("composer-offline", () => [alex], async () => {
			await addThisDoc();
			await workMode(composer(), "ask");
			await alex.context().setOffline(true);
			await composer().locator("[data-composer-offline]").waitFor(T);
			await text().fill("@@say Back online.");
			await send().click();
			expect(await text().inputValue()).toBe("@@say Back online.");
			await alex.context().setOffline(false);
			await until("the draft went", () => alex.locator("[data-work-dock='open'] [data-composer-text]").count(), (n) => n === 0, 20_000);
			await until("the answer is in", () => alex.locator("[data-doc-chats] :text('Back online.')").count(), (n) => n > 0, 30_000);
		}),
	);

	test(
		"Prototype mode: Specify shows Kind, Directions, Look and Also show; the choices reach the agent's message; the next run starts from nothing set",
		journey("composer-specify", () => [alex], async () => {
			await addThisDoc();
			await workMode(composer(), "prototype");
			expect((await send().innerText()).trim()).toMatch(/^Build prototype/);
			await composer().locator("[data-composer-specify-toggle]").click();
			const panel = composer().locator("[data-composer-specify]");
			await panel.waitFor(T);
			for (const label of ["Kind", "Directions", "Look", "Also show"]) expect(await panel.innerText()).toContain(label);
			expect(await panel.innerText()).toContain("Nothing set: decided from context");
			await panel.locator("[data-pref-kind='web']").click();
			await panel.locator("[data-pref-directions='2']").click();
			await panel.locator("[data-pref-also='empty']").click();
			expect(await panel.locator("[data-specify-summary]").innerText()).toContain("Left as it is, it would make a web app");
			await text().fill("Board rethink: a doc with its files in a side nav");
			await send().click();
			// The prototype's own chat opens, with the run's preferences in its first message.
			await until("the prototype's chat has the request", async () => {
				const { chats: blocks } = await e2e.api<{ chats: { chatId: string }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/block-chats`);
				for (const block of blocks) {
					const chat = await e2e.api<{ messages: Msg[] }>("alex", `/v1/chats/${block.chatId}`);
					const asked = chat.messages.find((m) => m.role === "user")?.text ?? "";
					if (asked.includes("Make a prototype")) return asked;
				}
				return "";
			}, (t) => t.includes("For this run: Kind: Web app. Directions: two."), 30_000);
			await openComposer();
			await workMode(composer(), "prototype");
			await composer().locator("[data-composer-specify-toggle]").click();
			expect(await composer().locator("[data-pref-kind='web']").getAttribute("aria-pressed")).toBe("false");
			expect(await composer().locator("[data-composer-mode-now]").getAttribute("data-composer-mode-now")).toBe("prototype");
		}),
	);
});

test("the composer logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
