import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, userId } from "./helpers.ts";

/**
 * Unread state and subscriptions: what someone follows (a task they were mentioned in, a doc they subscribed to)
 * is bold with a dot in their sidebar and on its tab once someone else changes it, with an `@` count for a mention;
 * opening it clears it for them only.
 */
let e2e: E2E;
let hannah: Page;
let alex: Page;
let ws: string;
const T = { timeout: 20_000 };
const WIDE = { width: 1440, height: 900 };
/** Where the screenshot goes when asked for (`UNREAD_SHOTS=<dir>`), for review; the test does not need it. */
const SHOTS = process.env.UNREAD_SHOTS;

type Item = { key: string; unread: boolean; mentions: number };
const item = async (who: "alex" | "hannah", key: string) => (await e2e.api<{ items: Item[] }>(who, `/v1/workspaces/${ws}/unread`)).items.find((i) => i.key === key);

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	hannah = await e2e.open("hannah", "/:org/w/:workspace", WIDE, { docs: true });
	alex = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
	await hannah.locator("[data-view='home']").waitFor(T);
}, 120_000);
afterAll(() => e2e?.stop());

const sidebar = (page: Page) => page.locator("[data-sidebar='left']").first();

describe("unread", () => {
	test(
		"a task Hannah is mentioned in is bold with a dot and an @ count in her sidebar; opening it clears it for her, not for Alex",
		journey("unread-mention", () => [hannah], async () => {
			const hannahId = await userId(e2e, "hannah");
			const task = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/tasks`, { json: { title: "Check the checkout copy", body: `Can you look at this, [[person:${hannahId}]](Hannah)?` } });
			const key = `task:${task.id}`;
			// Hannah answers in it: news for Alex, its maker.
			await e2e.api("hannah", `/v1/tasks/${task.id}`, { method: "PATCH", json: { body: `Can you look at this, [[person:${hannahId}]](Hannah)? Looking.` } });
			expect((await item("alex", key))?.unread).toBe(true);

			const row = sidebar(hannah).locator(`[data-nav-kind-section='unread'] [data-nav-doc='${key}']`);
			await row.waitFor(T);
			expect(await row.getAttribute("data-unread")).toBe("true");
			await row.locator("[data-nav-unread]").waitFor(T);
			expect((await row.locator("[data-nav-mentions]").innerText()).trim()).toBe("@1");
			expect(await row.evaluate((el) => !!el.querySelector(".font-semibold"))).toBe(true);
			const sections = await sidebar(hannah).locator("[data-nav-kind-section]").evaluateAll((all) => all.map((el) => el.getAttribute("data-nav-kind-section")));
			expect(sections.indexOf("unread")).toBe(sections.indexOf("messages") + 1);
			if (SHOTS) await hannah.screenshot({ path: `${SHOTS}/unread-sidebar.png` });

			await row.click();
			await hannah.waitForURL(/\/plan\?ref=task/, T);
			await until("Hannah's task is read", () => item("hannah", key), (found) => !!found && !found.unread && found.mentions === 0, 20_000);
			// It leaves the Unread section; Alex's own unread is his.
			await row.waitFor({ state: "detached", timeout: 20_000 });
			expect((await item("alex", key))?.unread).toBe(true);
		}),
	);

	test(
		"Subscribe on a doc's Linked panel: a change by Alex puts a dot on Hannah's tab for it, and opening the tab clears it",
		journey("unread-subscribe", () => [hannah], async () => {
			const doc = (await e2e.api<{ docs: { id: string; title: string }[] }>("alex", `/v1/workspaces/${ws}/library`)).docs[0]!;
			const key = `doc:${doc.id}`;
			await hannah.goto(`${e2e.baseUrl}${e2e.path(`/:org/w/:workspace/docs/${doc.id}`)}`, { waitUntil: "domcontentloaded" });
			const header = hannah.locator("[data-linked-subscription]");
			await header.waitFor(T);
			if ((await header.getAttribute("data-linked-subscription")) === "on") {
				await hannah.locator("[data-linked-subscribe]").click();
				await until("Unsubscribed", () => header.getAttribute("data-linked-subscription"), (v) => v === "off", 20_000);
			}
			expect((await hannah.locator("[data-linked-subscribe]").innerText()).trim()).toBe("Subscribe");
			await hannah.locator("[data-linked-subscribe]").click();
			await until("Subscribed", () => header.getAttribute("data-linked-subscription"), (v) => v === "on", 20_000);
			expect((await item("hannah", key))?.unread).toBe(false);

			// Away from the doc, its tab stays; Alex links it from a task.
			await sidebar(hannah).locator("[data-sidebar-places] [data-sidebar-nav='home']").click();
			await hannah.locator("[data-view='home']").waitFor(T);
			const tab = hannah.locator(`[data-tab='${key}']`).first();
			await tab.waitFor(T);
			expect(await tab.locator("[data-tab-unread]").count()).toBe(0);
			await e2e.api("alex", `/v1/workspaces/${ws}/tasks`, { json: { title: "Follow the brief", body: `See [[doc:${doc.id}]](${doc.title}).` } });
			await tab.locator("[data-tab-unread]").waitFor(T);
			expect((await item("hannah", key))?.unread).toBe(true);

			await tab.click();
			await hannah.waitForURL(new RegExp(`/docs/${doc.id}`), T);
			await tab.locator("[data-tab-unread]").waitFor({ state: "detached", timeout: 20_000 });
			await until("Hannah's doc is read", () => item("hannah", key), (found) => !!found && !found.unread, 20_000);

			// Unsubscribe: it is no longer followed.
			await hannah.locator("[data-linked-subscribe]").click();
			await until("Unsubscribed", () => header.getAttribute("data-linked-subscription"), (v) => v === "off", 20_000);
			expect(await item("hannah", key)).toBeUndefined();
		}),
	);

	test(
		"Alex's own project and cycle: Hannah's message in the project's chat and her change to the cycle make them bold with a dot for him; read, the project's row is muted",
		journey("unread-project-cycle", () => [alex], async () => {
			const project = e2e.seeded.container!;
			const cycle = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/cycles`, { json: { name: "Cycle 21", startsOn: "2026-12-01", endsOn: "2026-12-14" } });
			expect((await item("alex", `cycle:${cycle.id}`))?.unread).toBe(false);
			const chat = await e2e.api<{ id: string }>("hannah", `/v1/containers/${project.id}/conversation`);
			await e2e.api("hannah", `/v1/conversations/${chat.id}/messages`, { json: { body: "I had a look at the plan." } });
			await e2e.api("hannah", `/v1/cycles/${cycle.id}`, { method: "PATCH", json: { name: "Cycle 21 (checkout)" } });

			const projectRow = sidebar(alex).locator(`[data-nav-kind-section='active'] [data-unread]:has(a[href$='/c/${project.slug}'])`).first();
			await until("the project is unread for Alex", () => projectRow.getAttribute("data-unread").catch(() => null), (v) => v === "true", 20_000);
			await projectRow.locator("[data-nav-unread]").waitFor(T);
			expect(await projectRow.evaluate((el) => !!el.querySelector(".font-semibold"))).toBe(true);
			const cycleRow = sidebar(alex).locator(`[data-nav-kind-section='unread'] [data-nav-doc='cycle:${cycle.id}']`);
			await cycleRow.waitFor(T);
			await cycleRow.locator("[data-nav-unread]").waitFor(T);
			expect(await cycleRow.innerText()).toContain("Cycle 21 (checkout)");
			if (SHOTS) await alex.screenshot({ path: `${SHOTS}/unread-project-cycle.png` });

			// Read: the project opened and left, its row muted, no dot; the cycle opened leaves Unread.
			await projectRow.locator(`a[href$='/c/${project.slug}']`).first().click();
			await until("Alex's project is read", () => item("alex", `project:${project.id}`), (found) => !!found && !found.unread, 20_000);
			await sidebar(alex).locator("[data-sidebar-places] [data-sidebar-nav='home']").click();
			await until("the project's row is read", () => projectRow.getAttribute("data-unread"), (v) => v === "false", 20_000);
			expect(await projectRow.locator("[data-nav-unread]").count()).toBe(0);
			expect(await projectRow.evaluate((el) => !!el.querySelector(".text-fg-muted.truncate, .truncate.text-fg-muted"))).toBe(true);
			await cycleRow.click();
			await cycleRow.waitFor({ state: "detached", timeout: 20_000 });
		}),
	);
});
