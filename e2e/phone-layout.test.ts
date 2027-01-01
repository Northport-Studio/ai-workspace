import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, keepShot, makeItem } from "./helpers.ts";

/**
 * Phone layouts (wave 21): at 390×844 nothing is wider than the screen. An item page with a 200-letter title and 30
 * attached files keeps a compact head (the title two lines until tapped, its status in one row of chips), and every
 * Settings section has one header and no table wider than the screen. The desktop item page fits too.
 */
let e2e: E2E;
let phone: Page | undefined;
let desk: Page | undefined;
let scope = "";
let item: { id: string; key: string };

const T = { timeout: 20_000 };
const PHONE = { width: 390, height: 844 };
const TITLE = `Make the asset library's bulk select work on a phone ${"and keep every long title readable ".repeat(5)}`.slice(0, 200);

/** Nothing scrolls sideways: not the page, and no scroller but the ones that scroll sideways on purpose (chips, code). */
async function fits(page: Page, width: number): Promise<void> {
	const wide = await page.evaluate((w) => {
		const out: string[] = [];
		if (document.documentElement.scrollWidth > w) out.push(`the page is ${document.documentElement.scrollWidth}px wide`);
		for (const el of document.querySelectorAll<HTMLElement>("main, .settings-main, .p-main, [data-item-page]")) {
			if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible") out.push(`${el.tagName.toLowerCase()}.${el.className} scrolls sideways (${el.scrollWidth} > ${el.clientWidth})`);
		}
		return out;
	}, width);
	expect(wide).toEqual([]);
}

beforeAll(async () => {
	e2e = await startE2E();
	const project = e2e.seeded.workspace!.id;
	item = await makeItem(e2e, project, TITLE);
	scope = item.key.replace(/-\d+$/, "");
	const paths = Array.from({ length: 30 }, (_, i) => `docs/attachments/a-rather-long-file-name-for-the-phone-${String(i + 1).padStart(2, "0")}.md`);
	await e2e.api("alex", `/v1/projects/${project}/files/attach`, { json: { item: item.id, paths } });
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("phone layouts", () => {
	test("a chat channel and its thread keep a single title and fit the phone", journey("phone-layout-chat", () => [phone], async () => {
		phone ??= await e2e.open("alex", `/${e2e.seeded.org.slug}/chat`, PHONE, { touch: true });
		await phone.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/chat`, { waitUntil: "domcontentloaded" });
		await phone.locator("[data-chat-row]", { hasText: "asset-library" }).first().click();
		await phone.waitForURL(/\/chat\/cnv_/, T);
		await phone.locator("[data-chat-stream]").waitFor(T);
		expect(await phone.locator("[data-channel-head] h1").isVisible()).toBe(false);
		await fits(phone, PHONE.width);
		const field = phone.locator("[data-composer-field]:visible").first();
		await field.fill("Phone thread layout check");
		await field.press("Enter");
		const message = phone.locator("[data-message]", { hasText: "Phone thread layout check" }).first();
		await message.waitFor(T);
		await message.getByRole("button", { name: "Reply in thread", exact: true }).click({ force: true });
		await phone.locator("[data-thread-panel]").waitFor(T);
		await fits(phone, PHONE.width);
		await keepShot(phone, "phone-layout-chat-thread");
	}), 60_000);

	test(
		"an item page with a long title and 30 attached files: a compact head, nothing wider than the screen",
		journey("phone-layout-item", () => [phone, desk], async () => {
			phone = await e2e.open("alex", `/${e2e.seeded.org.slug}/${scope}/items/${item.key}`, PHONE, { touch: true });
			const title = phone.locator("[data-item-page] [data-item-title]");
			await title.waitFor(T);
			// Two lines at most until tapped; then the whole title.
			const folded = (await title.boundingBox())!.height;
			expect(folded).toBeLessThan(64);
			expect(await title.getAttribute("title")).toBe(TITLE);
			await title.click();
			expect(await title.getAttribute("aria-expanded")).toBe("true");
			expect((await title.boundingBox())!.height).toBeGreaterThan(folded);
			// The status and its facts are one row of chips, however many there are.
			const meta = phone.locator("[data-item-page] [data-item-meta]");
			expect((await meta.boundingBox())!.height).toBeLessThan(48);
			await fits(phone, PHONE.width);
			await keepShot(phone, "phone-layout-item");

			await phone.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/${scope}/items/${item.key}?tab=files`, { waitUntil: "domcontentloaded" });
			await phone.locator("[data-item-page] [data-item-tab]").waitFor(T);
			await phone.waitForTimeout(500);
			await fits(phone, PHONE.width);

			desk = await e2e.open("alex", `/${e2e.seeded.org.slug}/${scope}/items/${item.key}`, { width: 1440, height: 900 });
			await desk.locator("[data-item-page] [data-item-meta]").waitFor(T);
			await fits(desk, 1440);
		}),
		120_000,
	);

	test(
		"every Settings section: one header, nothing wider than the screen",
		journey("phone-layout-settings", () => [phone], async () => {
			const org = e2e.seeded.org.slug;
			phone ??= await e2e.open("alex", `/${org}/settings`, PHONE, { touch: true });
			const sections = ["general", "members", "storage", "usage", "api-keys", "models", "machines", "account", "notifications", "personal-api-keys", "agents", "github-accounts", "appearance", "my-features"];
			const project = ["work", "repos", "access", "resources", "processes", "items", "members"];
			for (const path of [...sections.map((s) => `/${org}/settings/${s}`), ...project.map((s) => `/${org}/${scope}/settings/${s}`)]) {
				await phone.goto(`${e2e.baseUrl}${path}`, { waitUntil: "domcontentloaded" });
				await phone.locator("[data-page='settings'] .settings-main").waitFor(T);
				await phone.waitForTimeout(400);
				// The phone's top bar is the one header: the section's own crumbs and title bar are not drawn.
				expect(await phone.locator("[data-page='settings'] .settings-main > .p-main-head:not([data-settings-unsaved])").count(), path).toBe(0);
				await fits(phone, PHONE.width);
				if (path.endsWith("/settings/repos")) await keepShot(phone, "phone-layout-settings-repos");
			}
		}),
		180_000,
	);
});
