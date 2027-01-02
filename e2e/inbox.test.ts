import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, WIDE } from "./helpers.ts";

/**
 * The Inbox (plan W30–W32): a mail source made in the inbox settings gets a webhook; a message its provider posts to
 * `/v1/hooks/mail/<token>` becomes a thread in the Inbox of the person who made the source. The thread is listed,
 * opens beside the list with its body, and the person's own folder is in the sidebar. The bell opens its list and
 * links to the Inbox. On a phone the list fits the 390px screen and a thread takes the screen.
 */
let e2e: E2E;
let desk: Page | undefined;
let phone: Page | undefined;
let threadId = "";

const T = { timeout: 20_000 };
const stamp = Date.now().toString(36).slice(-5);
const SUBJECT = `Invoice question ${stamp}`;

function rawMail(): string {
	return [
		"From: Dana Customer <dana@customer.test>",
		"To: support@yard.test",
		`Subject: ${SUBJECT}`,
		`Message-ID: <inbox-e2e-${stamp}@customer.test>`,
		`Date: ${new Date().toUTCString()}`,
		"Content-Type: text/plain; charset=utf-8",
		"",
		"Hello, the March invoice lists two seats but we have three. Can you check?",
		"",
	].join("\r\n");
}

beforeAll(async () => {
	e2e = await startE2E();
	const org = e2e.seeded.org.id;
	const source = await e2e.api<{ hookUrl: string | null }>("alex", `/v1/orgs/${org}/inbox/sources`, { json: { kind: "mail", name: "Support", address: "support@yard.test" } });
	const token = source.hookUrl?.split("/hooks/mail/")[1];
	if (!token) throw new Error("The new mail source came back without its webhook URL.");
	// The provider's post: the raw message, the token in the path its only credential.
	const res = await fetch(`${e2e.apiUrl}/v1/hooks/mail/${token}`, { method: "POST", headers: { "content-type": "message/rfc822" }, body: rawMail() });
	if (!res.ok) throw new Error(`The mail hook said ${res.status}: ${await res.text()}`);
	threadId = ((await res.json()) as { threadId: string }).threadId;
	await e2e.api("alex", `/v1/orgs/${org}/inbox/folders`, { json: { name: "Customers" } });
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("inbox", () => {
	test(
		"mail posted to a source's hook is a thread: listed, opened with its body, and the folders are in the list's folder picker",
		journey("inbox-desk", () => [desk], async () => {
			desk = await e2e.open("alex", "/:org/inbox", WIDE);
			const row = desk.locator(`[data-inbox-list] [data-thread='${threadId}']`);
			await row.waitFor(T);
			await expect(row.textContent()).resolves.toContain(SUBJECT);
			await until("the Customers folder", () => row.page().locator("[data-inbox='folder'] option").allTextContents(), (names) => names.includes("Customers"), 20_000);
			await keepShot(desk, "inbox-list");

			// A right-click has the row's actions.
			await row.click({ button: "right" });
			for (const name of ["Open", "Done", "Archive", "Snooze", "Copy link"]) await desk.getByRole("menuitem", { name: new RegExp(`^${name}`) }).first().waitFor(T);
			await desk.keyboard.press("Escape");

			await row.click();
			await desk.waitForURL(new RegExp(`[?&]t=${threadId}`), T);
			const pane = desk.locator(`[data-thread-pane='${threadId}']`);
			await pane.waitFor(T);
			await until("the thread's body", () => pane.textContent(), (text) => !!text?.includes("two seats"), 20_000);
			await keepShot(desk, "inbox-thread");

			// The bell: its list opens, and Open Inbox goes back to the Inbox.
			await desk.locator("[data-shell='bell']").click();
			await desk.locator("[data-bell='list']").waitFor(T);
			await keepShot(desk, "inbox-bell");
			await desk.getByRole("link", { name: "Open Inbox" }).click();
			await desk.waitForURL(/\/inbox/, T);
		}),
		120_000,
	);

	test(
		"on a phone the list fits the screen and a thread takes it",
		journey("inbox-phone", () => [phone], async () => {
			phone = await e2e.open("alex", "/:org/inbox", { width: 390, height: 844 }, { touch: true });
			const row = phone.locator(`[data-thread='${threadId}']`);
			await row.waitFor(T);
			expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
			await row.click();
			await phone.locator(`[data-thread-pane='${threadId}']`).waitFor(T);
			await keepShot(phone, "inbox-phone-thread");
		}),
		90_000,
	);
});
