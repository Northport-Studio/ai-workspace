import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, setRole } from "./helpers.ts";

/**
 * A runner's settings are a dialog with a tab per subject, the tab in the address (`?runner=<id>&runner-tab=<tab>`).
 * Someone who does not manage an organization's runner sees General and the Queue only, read only: the counts cover
 * the whole runner, the list only their own turns.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page | undefined;

const T = { timeout: 30_000 };
const DIALOG = "[data-dialog='runner-settings']";
const pages = () => [alex, ...(hannah ? [hannah] : [])];

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org");
}, 120_000);
afterAll(() => e2e?.stop());

const tabs = (page: Page) => page.locator(`${DIALOG} [role='tab']`).allInnerTexts();
const params = (page: Page) => new URL(page.url()).searchParams;

describe("runner settings", () => {
	test(
		"a deep link opens its tab, switching tabs replaces the address, arrow keys move between tabs, and closing drops both parameters",
		journey("runner-settings-tabs", pages, async () => {
			const id = e2e.seeded.runners.online.id;
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org")}?runner=${id}&runner-tab=network`, { waitUntil: "domcontentloaded" });
			await alex.locator(`${DIALOG}[data-runner-settings-tab='network'] [data-runner-direct]`).waitFor(T);
			expect((await tabs(alex)).map((t) => t.replace(/\s*\d+$/, ""))).toEqual(["General", "Agents and load", "Queue", "Hosting", "Network", "Machine and token"]);
			expect(await alex.title()).toBe("Network · Runner settings");

			const steps = await alex.evaluate(() => history.length);
			await alex.locator("#runner-settings-tab-queue").click();
			await alex.locator(`${DIALOG}[data-runner-settings-tab='queue'] [data-runner-queue]`).waitFor(T);
			await until("the address names the tab", async () => params(alex).get("runner-tab"), (tab) => tab === "queue");
			await alex.keyboard.press("ArrowDown");
			await until("the next tab opens", async () => params(alex).get("runner-tab"), (tab) => tab === "hosting");
			expect(await alex.evaluate(() => history.length)).toBe(steps);

			// An unknown tab is General.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org")}?runner=${id}&runner-tab=nonsense`, { waitUntil: "domcontentloaded" });
			await alex.locator(`${DIALOG}[data-runner-settings-tab='general'] [data-runner-glance]`).waitFor(T);

			await alex.locator(`${DIALOG} button:text-is('Done')`).click();
			await alex.locator(DIALOG).waitFor({ state: "detached", ...T });
			expect(params(alex).has("runner")).toBe(false);
			expect(params(alex).has("runner-tab")).toBe(false);
		}),
		90_000,
	);

	test(
		"a member who does not manage the runner sees General and the Queue read only: counts for the whole runner, only their own turns",
		journey("runner-settings-readonly", pages, async () => {
			const id = e2e.seeded.runners.online.id;
			const ws = e2e.seeded.workspace!.id;
			await setRole(e2e, "hannah", "editor");
			// A turn each, still running: Alex's and Hannah's.
			const chats: string[] = [];
			try {
				for (const who of ["alex", "hannah"] as const) {
					const chat = await e2e.api<{ id: string }>(who, `/v1/workspaces/${ws}/chat`);
					chats.push(chat.id);
					await e2e.api(who, `/v1/chats/${chat.id}/messages`, { json: { text: "@@say busy\n@@sleep 60000", provider: "fake" } });
				}
				await until("both turns run", () => e2e.api<{ counts: { running: number } }>("alex", `/v1/orgs/:org/runners/${id}/queue`), (q) => q.counts.running >= 2);

				hannah = await e2e.open("hannah", `/:org?runner=${id}`);
				const dialog = hannah.locator(`${DIALOG}[data-runner-settings-readonly]`);
				await dialog.locator("[data-runner-readonly-banner] >> text=Organization admins change the settings of this runner").waitFor(T);
				await dialog.locator("[data-runner-glance]").waitFor(T);
				expect((await tabs(hannah)).map((t) => t.replace(/\s*\d+$/, ""))).toEqual(["General", "Queue"]);
				expect(await dialog.locator("[data-runner-settings-footer]").innerText()).toBe("Read only");
				for (const label of ["Save", "Rotate token", "Remove", "Update now", "Reset device"]) expect(await dialog.locator(`button:text-is('${label}')`).count()).toBe(0);
				expect(await dialog.locator("input, [role='switch']").count()).toBe(0);

				await hannah.locator("#runner-settings-tab-queue").click();
				const queue = dialog.locator("[data-runner-queue]");
				await until("her own turn is listed", () => queue.locator("[data-queue-entry]").count(), (n) => n === 1);
				const text = await queue.innerText();
				expect(text).toContain("Hannah Lee");
				expect(text).not.toContain("Alex Kim");
				expect(text).toMatch(/[2-9] running/);
				await dialog.locator("[data-runner-queue-own] >> text=Only your own turns are listed.").waitFor(T);
				expect(await dialog.locator("[data-runner-retry-all]").count()).toBe(0);

				// A tab the address names that she may not open is General.
				await hannah.goto(`${e2e.baseUrl}${e2e.path("/:org")}?runner=${id}&runner-tab=hosting`, { waitUntil: "domcontentloaded" });
				await hannah.locator(`${DIALOG}[data-runner-settings-tab='general'] [data-runner-glance]`).waitFor(T);
				expect(await hannah.locator("[data-runner-hosting-settings]").count()).toBe(0);
			} finally {
				for (const [i, who] of (["alex", "hannah"] as const).entries()) if (chats[i]) await e2e.api(who, `/v1/chats/${chats[i]}/cancel`, { method: "POST" }).catch(() => {});
			}
		}),
		120_000,
	);
});

test("none of these pages logged an error", () => {
	expect(e2e.errors.filter((e) => !/Failed to load resource: the server responded with a status of 404/.test(e))).toEqual([]);
});
