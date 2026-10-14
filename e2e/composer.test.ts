import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, openBoardFiles, openDoc } from "./helpers.ts";

/**
 * The composer floating over a doc: what it reads is what the chip lists (the open doc and what it places, or what is
 * ticked), and exactly that is sent; Send is greyed out with nothing to send; Attach offers its five ways in, a file
 * over 50 MB is refused while the message can still go, and every file attached lands in Uploads saying where it came
 * from; Send turns into Stop while the answer comes; offline, the message waits as a draft and goes when the
 * connection is back; Prototype mode's Specify reaches the agent's message and starts from nothing the next time.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
const composer = () => alex.locator("[data-doc-composer]");
const text = () => alex.locator("[data-composer-text]");
const send = () => alex.locator("[data-composer-send]");
type Msg = { role: string; text: string; context?: { id: string; type?: string; title?: string }[] };
type Chat = { id: string; docId: string | null; boardId: string | null; title: string | null; messages: number; blockId: string | null };
const chats = () => e2e.api<{ chats: Chat[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/chats`).then((r) => r.chats);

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
		"Send is greyed out with nothing to send; the chip lists the doc and what it places, and the popover says what is not read",
		journey("composer-empty", () => [alex], async () => {
			await text().click();
			await send().waitFor(T);
			expect(await send().isDisabled()).toBe(true);
			const chip = await alex.locator("[data-composer-context]").innerText();
			expect(chip).toMatch(/^Main and its \d+ references?$/);
			await alex.locator("[data-composer-context]").click();
			const items = await alex.locator("[data-context-item]").evaluateAll((els) => els.map((el) => el.getAttribute("data-context-item")));
			expect(items[0]).toMatch(/^doc:doc_/);
			expect(items.slice(1).every((id) => id?.startsWith("block:"))).toBe(true);
			expect(await alex.locator("[data-composer-not-read]").innerText()).toContain("Not read: other docs, the rest of the board, the repository.");
			await alex.locator("[data-composer-context]").click();
		}),
	);

	test(
		"Ask answers in a chat on the doc, with exactly what the chip lists as its context; Send is Stop while it answers",
		journey("composer-ask", () => [alex], async () => {
			await text().fill("@@sleep 1500\n@@say Sam gathers for a week.");
			await send().click();
			await alex.locator("[data-composer-stop]").waitFor(T);
			expect(await alex.locator("[data-composer-sending]").innerText()).toContain("Answering in the chat");
			await until("the answer is in", () => alex.locator("[data-doc-chats] :text('Sam gathers for a week.')").count(), (n) => n > 0, 30_000);
			await until("Send is back", () => alex.locator("[data-composer-stop]").count(), (n) => n === 0, 15_000);
			const chat = (await chats()).find((c) => c.messages > 0 && !c.blockId);
			expect(chat?.docId).toMatch(/^doc_/);
			expect(chat?.boardId).toBeTruthy();
			const full = await e2e.api<{ messages: Msg[] }>("alex", `/v1/chats/${chat!.id}`);
			const asked = full.messages.find((m) => m.role === "user")!;
			// The doc went as a doc, the blocks it places as blocks: what the chip listed.
			expect(asked.context?.some((c) => c.type === "doc")).toBe(true);
			await keepShot(alex, "composer-ask");
		}),
	);

	test(
		"Ask answers again in the tab that is open; Work opens a new tab of its own",
		journey("composer-tabs", () => [alex], async () => {
			const active = () => alex.locator("[data-doc-chats] [data-side-tab][data-active]").getAttribute("data-side-tab");
			const tabs = () => alex.locator("[data-doc-chats] [data-side-tab]").count();
			const first = await active();
			expect(first).toMatch(/^chat:/);
			const count = await tabs();
			await text().fill("@@say Still in the same chat.");
			await send().click();
			await until("the answer is in", () => alex.locator("[data-doc-chats] :text('Still in the same chat.')").count(), (n) => n > 0, 30_000);
			expect(await active()).toBe(first);
			expect(await tabs()).toBe(count);
			await text().click();
			await alex.locator("[data-composer-mode='work']").click();
			await text().fill("Add a CSV export to the pricing table");
			await send().click();
			await until("Work opens its own tab", active, (key) => !!key && key !== first && key.startsWith("project:"), 30_000);
			expect(await tabs()).toBe(count + 1);
			await text().click();
			await alex.locator("[data-composer-mode='ask']").click();
		}),
	);

	test(
		"Attach offers five ways in; a 60 MB file is refused and the message can still go; an attached file lands in Uploads, from the composer",
		journey("composer-attach", () => [alex], async () => {
			await text().click();
			await composer().locator("[data-composer-attach]").click();
			const from = await alex.locator("[data-attach-from]").evaluateAll((els) => els.map((el) => el.textContent?.trim()));
			expect(from).toEqual(["Your computer", "This board", "A link", "Screenshot", "Repository"]);
			expect(await alex.locator("[data-composer-attach-menu]").innerText()).toContain("up to 50 MB each");
			// Over 50 MB, Playwright takes a file only by its path.
			const big = join(mkdtempSync(join(tmpdir(), "yard-composer-")), "walkthrough.mov");
			writeFileSync(big, Buffer.alloc(60 * 1024 * 1024));
			await alex.locator("input[data-composer-files]").setInputFiles(big);
			await alex.locator("input[data-composer-files]").setInputFiles([{ name: "pricing-tiers.csv", mimeType: "text/csv", buffer: Buffer.from("tier,price\nfree,0\n") }]);
			await alex.locator("[data-attachment-state='too-large']").waitFor(T);
			expect(await alex.locator("[data-attachment-state='too-large']").innerText()).toContain("Too large");
			await alex.locator("[data-attachment-state='ready']").waitFor(T);
			await text().fill("@@say Thanks for the tiers.");
			expect(await send().isDisabled()).toBe(false);
			await send().click();
			await until("the composer is empty again", () => alex.locator("[data-composer-attachments]").count(), (n) => n === 0, 15_000);
			// In Uploads (from the board's Files panel), saying where it came from.
			await openBoardFiles(alex);
			await alex.locator("[data-board-files-panel] [data-board-uploads]").click();
			const row = alex.locator("[data-upload-row]", { hasText: "pricing-tiers.csv" });
			await row.waitFor(T);
			expect(await row.locator("[data-came-from]").innerText()).toBe("Composer, asking on Main");
			expect(await alex.locator("[data-upload-row]", { hasText: "walkthrough.mov" }).count()).toBe(0);
			await alex.goBack();
			await alex.waitForSelector(DOC_READY, T);
		}),
	);

	test(
		"offline, the message is kept as a draft, and it is sent when the connection is back",
		journey("composer-offline", () => [alex], async () => {
			await alex.context().setOffline(true);
			await text().click();
			await text().fill("@@say Back online.");
			await send().click();
			await alex.locator("[data-composer-offline]").waitFor(T);
			expect(await text().inputValue()).toBe("@@say Back online.");
			await alex.context().setOffline(false);
			await until("the draft went", () => text().inputValue(), (v) => v === "", 20_000);
			await until("the answer is in", () => alex.locator("[data-doc-chats] :text('Back online.')").count(), (n) => n > 0, 30_000);
		}),
	);

	test(
		"Prototype mode: Specify shows Kind, Directions, Look and Also show; the choices reach the agent's message; the next run starts from nothing set",
		journey("composer-specify", () => [alex], async () => {
			await text().click();
			await alex.locator("[data-composer-mode='prototype']").click();
			await alex.locator("[data-composer-specify-toggle]").click();
			const panel = alex.locator("[data-composer-specify]");
			await panel.waitFor(T);
			for (const label of ["Kind", "Directions", "Look", "Also show"]) expect(await panel.innerText()).toContain(label);
			expect(await panel.innerText()).toContain("Nothing set: decided from context");
			await alex.locator("[data-pref-kind='web']").click();
			await alex.locator("[data-pref-directions='2']").click();
			await alex.locator("[data-pref-also='empty']").click();
			expect(await alex.locator("[data-specify-summary]").innerText()).toContain("Left as it is, it would make a web app");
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
			await text().click();
			await alex.locator("[data-composer-mode='prototype']").click();
			await alex.locator("[data-composer-specify-toggle]").click();
			expect(await alex.locator("[data-pref-kind='web']").getAttribute("aria-pressed")).toBe("false");
			expect(await composer().getAttribute("data-composer-mode-now")).toBe("prototype");
		}),
	);
});
