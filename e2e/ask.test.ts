import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, keepShot, makeItem, panelTab, seededProject, WIDE } from "./helpers.ts";

/**
 * Ask (plan W39, docs/architecture.md "Ask context"): on an item's page the right panel's Ask tab is "Looking at"
 * the item (`item:<KEY>`, once, though the page and the panel both name it). A chip dropped for the next question is
 * struck through and comes back on a click. The first question makes an agent chat (no item) and shows in the panel.
 * On the Inbox, a thread made by the mail hook is what Ask looks at instead.
 */
let e2e: E2E;
let desk: Page | undefined;
let item: { id: string; key: string };
let project: { id: string; key: string; name: string };
let threadId = "";

const T = { timeout: 20_000 };
const stamp = Date.now().toString(36).slice(-5);

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	item = await makeItem(e2e, project.id, `Ask journey item ${stamp}`);
	// A thread in Alex's Inbox, as a mail provider would post it to the source's hook.
	const source = await e2e.api<{ hookUrl: string | null }>("alex", `/v1/orgs/${e2e.seeded.org.id}/inbox/sources`, { json: { kind: "mail", name: "Ask desk", address: "ask-desk@yard.test" } });
	const token = source.hookUrl?.split("/hooks/mail/")[1];
	if (!token) throw new Error("The new mail source came back without its webhook URL.");
	const raw = ["From: Lee <lee@customer.test>", "To: ask-desk@yard.test", `Subject: Ask about ${stamp}`, `Message-ID: <ask-e2e-${stamp}@customer.test>`, "Content-Type: text/plain", "", "Is the export ready?", ""].join("\r\n");
	const res = await fetch(`${e2e.apiUrl}/v1/hooks/mail/${token}`, { method: "POST", headers: { "content-type": "message/rfc822" }, body: raw });
	if (!res.ok) throw new Error(`The mail hook said ${res.status}: ${await res.text()}`);
	threadId = ((await res.json()) as { threadId: string }).threadId;
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("ask", () => {
	test(
		"an item's page: Ask looks at the item, a chip drops and comes back, and a question shows in the panel",
		journey("ask-item", () => [desk], async () => {
			desk = await e2e.open("alex", `/${e2e.seeded.org.slug}/${project.key}/items/${item.key}`, WIDE);
			await desk.locator("[data-mount='main']").first().waitFor(T);
			const panel = await panelTab(desk, "Ask");
			const looking = panel.locator("[data-ask='looking-at']");
			const chip = looking.locator(`[data-ref='item:${item.key}']`);
			await chip.waitFor(T);
			expect(await chip.count()).toBe(1);
			await keepShot(desk, "ask-item");

			// Dropped for the next question: struck through, and a click puts it back.
			await chip.locator(".p-chip-x").click();
			const dropped = looking.locator(`button.dropped[data-ref='item:${item.key}']`);
			await dropped.waitFor(T);
			await dropped.click();
			await looking.locator(`.p-chip:not(.dropped)[data-ref='item:${item.key}']`).waitFor(T);

			const question = `What is left on ${item.key}?`;
			await panel.locator("[data-composer-field]").fill(question);
			await panel.locator("[data-composer-send]").click();
			await panel.locator("[data-agent-message='user']", { hasText: question }).waitFor(T);
			await panel.locator("[data-agent-message='agent']").first().waitFor({ timeout: 60_000 });
			await panel.locator("[data-ask='open-in-chat']").waitFor(T);
		}),
		120_000,
	);

	test(
		"the Inbox: Ask looks at the open thread",
		journey("ask-inbox", () => [desk], async () => {
			desk ??= await e2e.open("alex", "/:org/inbox", WIDE);
			await desk.goto(`${e2e.baseUrl}${e2e.path("/:org/inbox")}?t=${threadId}`, { waitUntil: "domcontentloaded" });
			await desk.locator(`[data-thread-pane='${threadId}']`).waitFor(T);
			const panel = await panelTab(desk, "Ask");
			await panel.locator(`[data-ask='looking-at'] [data-ref='inbox:${threadId}']`).waitFor(T);
			// The item's chip went with its page.
			expect(await panel.locator(`[data-ask='looking-at'] [data-ref='item:${item.key}']`).count()).toBe(0);
			await keepShot(desk, "ask-inbox");
		}),
		90_000,
	);
});
