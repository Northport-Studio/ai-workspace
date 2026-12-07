import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page, Route } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey } from "./helpers.ts";
import { StandInRunner } from "./stand-in-runner.ts";

/**
 * A turn refused because the runner has no vault access (`vault_missing`) offers the fix in the chat: an org admin
 * follows "Approve vault access" to that runner's approval card on the Runners page (scrolled to, outlined, focused),
 * approves it there, and Retry in the chat sends the message again. A member who is not an admin is told only an
 * admin can approve it and copies a link for one.
 *
 * The scripted agent cannot make the API refuse a turn for the vault (that needs a sealed sign-in on a runner without
 * a grant: apps/api/src/lib/chat/turn-start-error.test.ts covers it), so the turn here fails for real and the chat
 * the browser reads names `vault_missing` and the unapproved runner, as the API stores it.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page | undefined;
/** An organization runner that connected but holds no vault key: it waits for an admin. */
const lockedOut = new StandInRunner("de-threadripper-1");
const SHOTS = process.env.YARD_E2E_SHOTS;

const T = { timeout: 30_000 };
const SIDEBAR = "[data-sidebar='right']";
const pages = () => [alex, ...(hannah ? [hannah] : [])];
const MESSAGE = "Runner de-threadripper-1 has no vault access. An org admin approves it on the Runners page.";

interface ChatMessageJson {
	role: string;
	error: Record<string, unknown> | null;
}

/** The chat as the API answers it, with its last failed agent message refused for the vault on the locked-out runner. */
async function asVaultRefusal(route: Route) {
	const res = await route.fetch();
	const body = (await res.json()) as { messages?: ChatMessageJson[] };
	const failed = body.messages?.findLast((m) => m.role === "agent" && m.error);
	if (failed) failed.error = { message: MESSAGE, auth: false, code: "vault_missing", runnerId: lockedOut.id };
	await route.fulfill({ response: res, json: body });
}

/** The seeded project with its chat on screen: on a phone, its Chat tab. */
async function openProject(page: Page, phone = false) {
	// The chat is read by its id, or as the person's chat of the project.
	await page.route(/\/v1\/(chats\/cht_[a-z0-9]+|workspaces\/[a-z0-9_]+\/chat)(\?.*)?$/, (route) => (route.request().method() === "GET" ? asVaultRefusal(route) : route.continue()));
	await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${e2e.seeded.container!.slug}`, { waitUntil: "domcontentloaded" });
	if (phone) await page.locator("[data-project-chat-toggle] button").click(T);
	await page.waitForSelector(`${SIDEBAR}[data-chat-id]`, T);
}
const chatId = (page: Page) => page.locator(`${SIDEBAR}[data-chat-id]`).first().getAttribute("data-chat-id");
const agentReplies = async (page: Page) => (await e2e.api<{ messages: ChatMessageJson[] }>("alex", `/v1/chats/${await chatId(page)}`)).messages.filter((m) => m.role === "agent").length;
const shot = async (page: Page, name: string) => {
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

beforeAll(async () => {
	e2e = await startE2E();
	const created = await e2e.api<{ runner: { id: string }; token: string }>("alex", "/v1/orgs/:org/runners", { json: { name: "de-threadripper-1" } });
	lockedOut.id = created.runner.id;
	await lockedOut.connect(e2e.apiUrl, created.token);
	// The org's vault lists it as waiting for approval, with its key's fingerprint.
	await until(
		"the runner waits for vault approval",
		() => e2e.api<{ pending: { runnerId: string; fingerprint: string | null }[] }>("alex", `/v1/orgs/${e2e.seeded.org!.id}/vault`),
		(v) => v.pending.some((p) => p.runnerId === lockedOut.id && !!p.fingerprint),
		15_000,
	);
	alex = await e2e.context("alex", { width: 1440, height: 900 }).then((c) => c.newPage());
	await openProject(alex);
}, 120_000);
afterAll(() => {
	lockedOut.close();
	return e2e?.stop();
});

describe("a turn refused for vault access", () => {
	test(
		"an org admin approves the runner from the chat's banner and Retry sends the message again",
		journey("vault-approval-admin", pages, async () => {
			await alex.fill(`${SIDEBAR} textarea`, "@@fail The runner could not open the sign-in.");
			await alex.click(`${SIDEBAR} [aria-label='Message composer'] button[aria-label='Send']`);
			await alex.waitForSelector(`${SIDEBAR}[data-chat-status='error']`, T);
			// The failed turn as the browser reads it again: refused for the vault.
			await alex.reload({ waitUntil: "domcontentloaded" });
			const card = alex.locator("[data-chat-error='vault']").last();
			await card.waitFor(T);
			const text = await card.innerText();
			expect(text).toContain("The computer can't open this organization's secrets.");
			expect(text).toContain(MESSAGE);
			expect(text).not.toContain("The agent stopped with an error.");
			expect(await card.locator("[data-chat-vault-admin-only]").count()).toBe(0);
			const approve = card.locator("[data-chat-vault-approve] a");
			expect(await approve.innerText()).toContain("Approve vault access");
			expect(await approve.getAttribute("href")).toBe(`${e2e.path("/:org")}/runners?approve=${lockedOut.id}`);
			expect(await card.locator("[data-chat-retry] button").count()).toBe(1);
			await card.scrollIntoViewIfNeeded();
			await shot(alex, "chat-vault-admin");

			// Keyboard reaches it: a real link, focused and followed with Enter.
			await approve.focus();
			await alex.keyboard.press("Enter");
			// The old Runners address opens the Runners panel over the organization's home, on the runner's card.
			await alex.waitForURL((url) => url.pathname === e2e.path("/:org") && url.searchParams.has("runners"), T);
			const approval = alex.locator(`[data-runners-panel] [data-runner-vault-approval='de-threadripper-1'][data-highlighted]`);
			await approval.waitFor(T);
			// No settings dialog over it, the address is clean again, and the card has focus and is in view.
			expect(await alex.locator("[data-dialog='runner-settings']").count()).toBe(0);
			await until("the approve parameter is dropped", () => new URL(alex.url()).searchParams.has("approve"), (has) => !has);
			await until("the card has focus", () => approval.evaluate((el) => el === document.activeElement), (yes) => yes);
			await until("the card is in view", () => approval.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), (yes) => yes);
			await shot(alex, "runners-vault-highlighted");

			await approval.getByRole("button", { name: "Approve vault access" }).click();
			await until("the runner holds the vault", () => lockedOut.vault.vaultIds.length, (n) => n > 0, 15_000);
			await approval.waitFor({ state: "detached", ...T });

			// The link again, now that it is approved: a toast says so, and nothing is outlined.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org")}/runners?approve=${lockedOut.id}`, { waitUntil: "domcontentloaded" });
			await alex.locator("[role='status']", { hasText: "de-threadripper-1 already has vault access. Retry the message in the chat." }).first().waitFor(T);

			// Back in the chat, Retry runs the turn once more.
			await openProject(alex);
			const before = await agentReplies(alex);
			const again = alex.locator("[data-chat-error='vault']").last();
			await again.waitFor(T);
			await again.locator("[data-chat-retry] button").click();
			await until("the turn ran again", () => agentReplies(alex), (n) => n > before, 30_000);
		}),
		120_000,
	);

	test(
		"a member who is not an admin is told only an admin approves it, and copies a link for one",
		journey("vault-approval-member", pages, async () => {
			const context = await e2e.context("hannah", { width: 390, height: 844 });
			await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: e2e.baseUrl });
			hannah = await context.newPage();
			await openProject(hannah, true);
			const card = hannah.locator("[data-chat-error='vault']").last();
			await card.waitFor(T);
			expect(await card.innerText()).toContain("Only an org admin can approve it.");
			expect(await card.locator("[data-chat-vault-approve]").count()).toBe(0);
			// At phone width the banner wraps: nothing is wider than the screen.
			expect(await hannah.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
			expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
			await card.scrollIntoViewIfNeeded();
			await shot(hannah, "chat-vault-member-phone");
			await card.locator("[data-chat-vault-copy] button").click();
			await hannah.locator("[role='status']", { hasText: "Link copied" }).first().waitFor(T);
			expect(await hannah.evaluate(() => navigator.clipboard.readText())).toBe(`${e2e.baseUrl}${e2e.path("/:org")}/runners?approve=${lockedOut.id}`);

			// The link, opened by a member: a notice, no approval card.
			await hannah.goto(`${e2e.baseUrl}${e2e.path("/:org")}/runners?approve=${lockedOut.id}`, { waitUntil: "domcontentloaded" });
			await hannah.locator("[data-vault-approve-notice]", { hasText: "Only an org admin can approve vault access." }).waitFor(T);
			expect(await hannah.locator("[data-runner-vault-approval]").count()).toBe(0);
		}),
		90_000,
	);
});

test("none of these pages logged an error", () => {
	expect(e2e.errors.filter((e) => !/Failed to load resource: the server responded with a status of 404/.test(e))).toEqual([]);
});
