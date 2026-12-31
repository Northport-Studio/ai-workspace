import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, makeItem, toast } from "./helpers.ts";

/**
 * The phone (O54, O55): at 390×844 on a touch screen the app installs (its manifest and a service worker that keeps
 * only the static shell, never an API answer), the tab bar's controls are big enough to tap, and an item's Start
 * opens the Start work sheet, whose Start begins the work. The calendar works there too: day, week and month, and a
 * new entry from its sheet.
 */
let e2e: E2E;
let phone: Page | undefined;
let scope = "";
let item: { id: string; key: string };

const T = { timeout: 20_000 };
const PHONE = { width: 390, height: 844 };

async function fits(page: Page): Promise<void> {
	const wide = await page.evaluate(() => document.documentElement.scrollWidth);
	expect(wide).toBeLessThanOrEqual(PHONE.width);
}

beforeAll(async () => {
	e2e = await startE2E();
	item = await makeItem(e2e, e2e.seeded.workspace!.id, "Tidy the phone tab bar");
	// The project's key is the item's prefix (`KEY-n`): the scope of its `/<org>/<KEY>/…` pages.
	scope = item.key.replace(/-\d+$/, "");
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("phone", () => {
	test(
		"installable: the manifest, a service worker that keeps no /v1/ answer, and tab bar controls big enough to tap",
		journey("phone-install", () => [phone], async () => {
			phone = await e2e.open("alex", `/${e2e.seeded.org.slug}/inbox`, PHONE, { touch: true });
			await phone.locator("[data-shell='phone'] .p-tabbar").waitFor(T);
			await fits(phone);
			// One page at a time: the desktop's document tabs and Split are not drawn.
			expect(await phone.locator("[data-pane-strip]").isVisible()).toBe(false);

			const manifest = await phone.evaluate(async () => {
				const href = document.querySelector<HTMLLinkElement>("link[rel='manifest']")?.href;
				return href ? ((await (await fetch(href)).json()) as { start_url?: string; display?: string; icons?: { sizes?: string; purpose?: string }[] }) : null;
			});
			expect(manifest?.display).toBe("standalone");
			expect(manifest?.icons?.some((icon) => icon.sizes === "512x512" && icon.purpose === "maskable")).toBe(true);

			// The worker takes over, then what it keeps is the shell: no API answer, whatever the page has fetched.
			await until("the service worker", () => phone!.evaluate(async () => !!(await navigator.serviceWorker?.getRegistration())?.active), Boolean, 20_000);
			await phone.reload({ waitUntil: "domcontentloaded" });
			await phone.locator("[data-shell='phone'] .p-tabbar").waitFor(T);
			const kept = await phone.evaluate(async () => {
				const urls: string[] = [];
				for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
				return urls;
			});
			expect(kept.filter((path) => path.includes("/v1/"))).toEqual([]);

			// Every control of the tab bar is at least 44×44.
			const small = await phone.locator("[data-shell='phone'] .p-tabbar a, [data-shell='phone'] .p-tabbar button").evaluateAll((els) =>
				els.map((el) => el.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44).length,
			);
			expect(small).toBe(0);
			await keepShot(phone, "phone-inbox");
		}),
		120_000,
	);

	test(
		"Start work from the sheet: an item's Start opens the sheet, and its Start begins the work",
		journey("phone-start-work", () => [phone], async () => {
			phone = phone ?? (await e2e.open("alex", "/:org/inbox", PHONE, { touch: true }));
			await phone.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/${scope}/items/${item.key}`, { waitUntil: "domcontentloaded" });
			const open = phone.locator("[data-item-start]");
			await open.waitFor(T);
			await fits(phone);
			await open.click();

			const sheet = phone.locator("[data-start-work-sheet]");
			await sheet.waitFor(T);
			await fits(phone);
			await keepShot(phone, "phone-start-work-sheet");
			await sheet.locator("[data-start-work-go]").click();
			await sheet.waitFor({ state: "detached", timeout: 20_000 });
			await toast(phone, new RegExp(`Started work on ${item.key}|${item.key} is queued`)).waitFor(T);
		}),
		120_000,
	);

	test(
		"calendar: the day's agenda, a week of days, a month of dots with the picked day under it, and a new entry from the sheet",
		journey("phone-calendar", () => [phone], async () => {
			phone = phone ?? (await e2e.open("alex", "/:org/inbox", PHONE, { touch: true }));
			await phone.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/${scope}/calendar`, { waitUntil: "domcontentloaded" });
			// A phone opens on the day: its agenda, with the controls in a bar under the title.
			await phone.locator("[data-calendar-day-view] [data-calendar-agenda]").waitFor(T);
			await phone.locator("[data-calendar-bar]").waitFor(T);
			await fits(phone);

			const bar = phone.locator("[data-calendar-bar]");
			await bar.getByRole("radio", { name: "Week" }).or(bar.getByRole("tab", { name: "Week" })).or(bar.getByRole("button", { name: "Week" })).first().click();
			await phone.locator("[data-calendar-week]").waitFor(T);
			await fits(phone);

			await bar.getByRole("radio", { name: "Month" }).or(bar.getByRole("tab", { name: "Month" })).or(bar.getByRole("button", { name: "Month" })).first().click();
			const month = phone.locator("[data-calendar-month]");
			await month.waitFor(T);
			await fits(phone);
			// A tap on a day picks it: its agenda shows under the grid, and the page stays on the month.
			const day = month.locator("[data-calendar-day]").nth(10);
			const picked = (await day.getAttribute("data-calendar-day"))!;
			await day.click();
			await phone.locator(`[data-calendar-agenda='${picked}']`).waitFor(T);
			expect(await month.isVisible()).toBe(true);

			// A new entry opens in a sheet that fits the screen, and lands on the picked day.
			await phone.locator("[data-calendar-new]").first().click();
			const sheet = phone.locator("[data-calendar-sheet]");
			await sheet.waitFor(T);
			await fits(phone);
			await sheet.getByLabel("Title").fill("Phone standup");
			await keepShot(phone, "phone-calendar-new-entry");
			await sheet.getByRole("button", { name: "Add" }).click();
			await sheet.waitFor({ state: "detached", timeout: 20_000 });
			await phone.locator(`[data-calendar-agenda='${picked}'] [data-calendar-entry]`, { hasText: "Phone standup" }).waitFor(T);
			await keepShot(phone, "phone-calendar-month");
		}),
		120_000,
	);
});
