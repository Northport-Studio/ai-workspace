import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { createEmpty, journey, keepShot, modeList, navSection, pickMode } from "./helpers.ts";

/**
 * Your context (the box above New project, the workspace draft's refs): anything dropped on it from any page is added
 * there and the page stays; it survives going elsewhere and a reload; "Start a project with it" brings Home's composer
 * with it as chips, and Create empty makes the project with it. The Attached tab: Kept as, Since then, Update and Add all
 * to context.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const pages = () => [alex];
const ws = () => e2e.seeded.workspace!.id;
const base = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });
const contextBox = () => alex.locator("[data-sidebar='left'] [data-context-box]");

async function dropOnContext(from: ReturnType<Page["locator"]>): Promise<string> {
	const dataTransfer = await alex.evaluateHandle(() => new DataTransfer());
	await from.dispatchEvent("dragstart", { dataTransfer });
	const to = alex.locator("[data-sidebar='left'] [data-drop-target='context']");
	await to.waitFor(T);
	await to.dispatchEvent("dragenter", { dataTransfer });
	await to.dispatchEvent("dragover", { dataTransfer });
	const layer = alex.locator("[data-drop-layer]");
	await layer.first().waitFor({ timeout: 5_000 });
	const words = (await layer.allInnerTexts()).join(" ").trim();
	await to.dispatchEvent("drop", { dataTransfer });
	await alex.evaluate(() => window.dispatchEvent(new DragEvent("dragend")));
	return words;
}

/** Empties the context box from its menu, when it holds anything. */
async function clearContext(): Promise<void> {
	if (!(await contextBox().count())) return;
	await contextBox().locator("[data-context-head]").click();
	await alex.locator("[data-context-action='clear']").click();
	await contextBox().waitFor({ state: "detached", ...T });
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
}, 240_000);
afterAll(() => e2e?.stop());

describe("your context", () => {
	test(
		"anything dropped on the context box is added over the page, it survives a reload, and Start a project with it brings Home's composer with it, where Create empty makes the project",
		journey("draft-bar", pages, async () => {
			await alex.goto(`${base()}/history`, { waitUntil: "domcontentloaded" });
			const docs = await navSection(alex, "docs");
			const row = docs.locator("[data-nav-doc][data-nav-kind='doc']", { hasText: "Main" }).first();
			await row.waitFor(T);
			const docId = (await row.getAttribute("data-nav-doc"))!;
			const address = alex.url();
			await clearContext();

			// A drag shows where; a drop adds it to the box, and the page stays.
			const words = await dropOnContext(row.locator("a").first());
			expect(words).toContain("Drop to add to your context");
			await contextBox().locator(`[data-context-chip='doc:${docId}']`).waitFor(T);
			expect(await contextBox().getAttribute("data-context-box")).toBe("1");
			expect(alex.url()).toBe(address);
			await keepShot(alex, "draft-bar");

			// Tabs and a reload keep it.
			await alex.goto(`${base()}/git`, { waitUntil: "domcontentloaded" });
			await contextBox().locator(`[data-context-chip='doc:${docId}']`).waitFor(T);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await contextBox().locator(`[data-context-chip='doc:${docId}']`).waitFor(T);

			// Its menu: Start a project with it goes to Home's composer, with the doc as a chip.
			await contextBox().locator("[data-context-head]").click();
			await alex.locator(`[data-context-row='doc:${docId}']`).waitFor(T);
			await alex.locator("[data-context-action='start']").click();
			const box = alex.locator("[data-view='home'] [data-composer='start']").first();
			await box.waitFor(T);
			await box.locator(`[data-composer-chip='doc:${docId}']`).waitFor(T);
			await box.locator("[data-composer-text]").fill("Resumable uploads: big files should survive a dropped connection.");
			await keepShot(alex, "multi-new");

			// Create empty: the project, no turn, with the doc in its context.
			const before = new Set((await e2e.api<{ containers: { id: string }[] }>("alex", `/v1/workspaces/${ws()}/containers`)).containers.map((one) => one.id));
			await createEmpty(box);
			await alex.waitForURL(/\/c\//, T);
			type Made = { id: string; unstarted?: boolean; context: { title: string }[] };
			const made = await until("the project is made", async () => (await e2e.api<{ containers: Made[] }>("alex", `/v1/workspaces/${ws()}/containers`)).containers.find((one) => !before.has(one.id)) ?? null, (one) => !!one, 20_000);
			expect(made!.unstarted).toBe(true);
			expect(made!.context.some((entry) => entry.title === "Main")).toBe(true);
		}),
	);

	test(
		"Home's box always shows what it starts as and the spec, has no Set up, says Start and Create empty, and a slash command still sets a goal",
		journey("draft-home", pages, async () => {
			await alex.goto(base(), { waitUntil: "domcontentloaded" });
			const box = alex.locator("[data-composer='start']").first();
			await box.waitFor(T);
			// What it starts as and the spec are there from the first look, not only after a command; there is no Set up here.
			await box.locator("[data-composer-mode-now='work']").waitFor(T);
			expect(await modeList(box)).toEqual(["ask:false", "work:true", "prototype:false", "goal:false"]);
			await box.locator("[data-composer-spec-first='off']").waitFor(T);
			expect(await box.locator("[data-composer-setup]").count()).toBe(0);
			// Start's arrow menu: other ways to start the same text, as menus.html draws; Create empty is in the + menu.
			await box.locator("[data-composer-start-menu]").click();
			for (const way of ["open", "stay", "later"]) await alex.locator(`[role='menu'] [data-composer-start-way='${way}']`).waitFor(T);
			await alex.keyboard.press("Escape");
			await box.locator("[data-composer-attach]").click();
			await alex.locator("[role='menu'] [data-composer-empty]").waitFor(T);
			await alex.keyboard.press("Escape");
			expect((await box.locator("[data-composer-send]").innerText()).trim()).toContain("Start");
			await box.locator("[data-composer-text]").fill("/goal");
			await box.locator("[data-composer-text]").press("Enter");
			await box.locator("[data-composer-mode-now='goal']").waitFor(T);
			await pickMode(box, "work");
			await pickMode(box, "prototype");
			await box.locator("[data-composer-mode-now='prototype']").waitFor(T);
			await pickMode(box, "work");
		}),
	);
});

describe("Attached", () => {
	test(
		"a file kept live says what happened since; Update takes the new one; everything goes to your context; what is kept is listed",
		journey("attached", pages, async () => {
			const container = e2e.seeded.container!;
			await put("uploads/limits.md", "about 200 MB\n");
			await e2e.api("alex", `/v1/containers/${container.id}/attachments/from-origin`, { json: { origin: "uploads/limits.md", keptAs: "live", addedBecause: "It links this file" } });
			await alex.goto(`${base()}/c/${container.slug}?tab=context`, { waitUntil: "domcontentloaded" });
			const row = alex.locator("[data-attachment-table] [data-attachment-row^='attachment:']", { hasText: "limits.md" });
			await row.waitFor(T);
			expect(await row.locator("[data-attachment-kept]").getAttribute("data-attachment-kept")).toBe("live");
			await until("it is the same", () => row.locator("[data-attachment-since]").getAttribute("data-attachment-since"), (word) => word === "Same", 20_000);
			await alex.locator("[data-kept='directory']").waitFor(T);
			expect(await alex.locator("[data-kept='close']").innerText()).toContain("uncommitted work");

			// The origin changes.
			await put("uploads/limits.md", "about 180 MB, measured over 30 days\n");
			await alex.reload({ waitUntil: "domcontentloaded" });
			await until("it changed", () => row.locator("[data-attachment-since]").getAttribute("data-attachment-since"), (word) => word === "Changed", 30_000);
			await keepShot(alex, "attached");
			await row.locator("[data-attachment-update] button").click();
			await until("it is the same again", () => row.locator("[data-attachment-since]").getAttribute("data-attachment-since"), (word) => word === "Same", 20_000);

			// Add all to context: the attached files go to the context box.
			await clearContext();
			await alex.locator("[data-attached-to-context] button").click();
			await contextBox().locator("[data-context-chip]").first().waitFor(T);
			expect(Number(await contextBox().getAttribute("data-context-box"))).toBeGreaterThan(0);
			await clearContext();
			await navSection(alex, "projects");
		}),
	);
});
