import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, navSection, sidebarView } from "./helpers.ts";

/**
 * The draft bar over any page: things dropped in, what they bring along with why and a tick, Set up, Start and Create
 * empty, surviving a reload; and the Attached tab with Kept as, Since then, Update and Add to a new draft.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const pages = () => [alex];
const ws = () => e2e.seeded.workspace!.id;
const base = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${ws()}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });

async function dropOnDraft(from: ReturnType<Page["locator"]>, to: ReturnType<Page["locator"]>): Promise<string> {
	const dataTransfer = await alex.evaluateHandle(() => new DataTransfer());
	await from.dispatchEvent("dragstart", { dataTransfer });
	await to.waitFor(T);
	await to.dispatchEvent("dragenter", { dataTransfer });
	await to.dispatchEvent("dragover", { dataTransfer });
	const layer = alex.locator("[data-drop-layer]");
	await layer.waitFor({ timeout: 5_000 });
	const words = (await layer.innerText()).trim();
	await to.dispatchEvent("drop", { dataTransfer });
	await alex.evaluate(() => window.dispatchEvent(new DragEvent("dragend")));
	return words;
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
}, 240_000);
afterAll(() => e2e?.stop());

describe("the draft", () => {
	test(
		"anything dropped starts it over the page, it survives a reload, Collect ticks, Set up, and Create empty makes the project",
		journey("draft-bar", pages, async () => {
			await alex.goto(`${base()}/history`, { waitUntil: "domcontentloaded" });
			await sidebarView(alex, "resources");
			const row = alex.locator("[data-sidebar='left'] [data-nav-doc][data-nav-kind='doc']", { hasText: "Main" }).first();
			await row.waitFor(T);
			const address = alex.url();

			// A drag shows where; a drop brings the bar, and the page stays.
			const words = await dropOnDraft(row.locator("a").first(), alex.locator("[data-draft-drop]"));
			expect(words).toContain("Drop to start a draft");
			const bar = alex.locator("[data-draft-bar='collect']");
			await bar.waitFor(T);
			await bar.locator("[data-resource^='doc:']").first().waitFor(T);
			expect(alex.url()).toBe(address);
			await alex.locator("[data-draft-title]").fill("Resumable uploads");
			await keepShot(alex, "draft-bar");

			// Tabs and a reload keep it.
			await alex.goto(`${base()}/git`, { waitUntil: "domcontentloaded" });
			await bar.waitFor(T);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await bar.waitFor(T);
			expect(await alex.locator("[data-draft-title]").inputValue()).toBe("Resumable uploads");

			// Collect: what came, why, and a tick.
			await bar.locator("[data-draft-continue] button").click();
			const list = alex.locator("[data-draft-collect]");
			await list.waitFor(T);
			const item = list.locator("[data-draft-item^='doc:']").first();
			await item.waitFor(T);
			expect(await item.locator("[data-draft-why]").innerText()).toBe("You dropped this");
			await item.getByRole("checkbox").click();
			await until("it is unticked", () => item.getAttribute("data-draft-ticked"), (on) => on === "false");
			await keepShot(alex, "draft-deps");
			await item.getByRole("checkbox").click();
			await until("it is ticked again", () => item.getAttribute("data-draft-ticked"), (on) => on === "true");

			// Set up: repositories, rules, the directory and what it starts as.
			await list.locator("[data-draft-collect-continue] button").click();
			const setup = alex.locator("[data-draft-setup]");
			await setup.waitFor(T);
			await setup.locator("[data-draft-repo='atlas']").waitFor(T);
			await setup.locator("[data-draft-rule]").first().waitFor(T);
			expect(await setup.locator("[data-draft-directory]").innerText()).toContain("resumable-uploads/");
			await setup.locator("[data-draft-repo='atlas']").getByRole("checkbox").click();
			await until("the repository is ticked", () => setup.locator("[data-draft-repo='atlas']").getAttribute("data-draft-ticked"), (on) => on === "true");
			await setup.locator("[data-draft-about]").fill("Big files should survive a dropped connection.");
			await keepShot(alex, "multi-new");

			// Create empty: the project, no turn, and the bar is gone.
			await setup.locator("[data-draft-empty-project] button").click();
			await alex.waitForURL(/\/c\/resumable-uploads/, T);
			await alex.locator("[data-draft-bar]").waitFor({ state: "detached", ...T });
			const list2 = await e2e.api<{ containers: { slug: string; unstarted?: boolean; repos: { fullName: string }[]; context: { title: string }[] }[] }>("alex", `/v1/workspaces/${ws()}/containers`);
			const made = list2.containers.find((one) => one.slug.startsWith("resumable-uploads"))!;
			expect(made.unstarted).toBe(true);
			expect(made.repos.some((repo) => repo.fullName.endsWith("atlas"))).toBe(true);
			expect(made.context.some((entry) => entry.title === "Main")).toBe(true);
		}),
	);

	test(
		"Home's box always shows what it starts as and the spec, has no Set up, says Start and Create empty, and a slash command still sets a goal",
		journey("draft-home", pages, async () => {
			await alex.goto(base(), { waitUntil: "domcontentloaded" });
			const box = alex.locator("[data-composer='start']").first();
			await box.waitFor(T);
			// What it starts as and the spec are there from the first look, not only after a command; there is no Set up here.
			await box.locator("[data-composer-mode='work'][aria-checked='true']").waitFor(T);
			await box.locator("[data-composer-mode='prototype']").waitFor(T);
			await box.locator("[data-composer-spec-first='off']").waitFor(T);
			expect(await box.locator("[data-composer-setup]").count()).toBe(0);
			await box.locator("[data-composer-empty]").waitFor(T);
			expect((await box.locator("[data-composer-send]").innerText()).trim()).toContain("Start");
			await box.locator("[data-composer-text]").fill("/goal");
			await box.locator("[data-composer-text]").press("Enter");
			await box.locator("[data-composer-mode='goal'][aria-checked='true']").waitFor(T);
			await box.locator("[data-composer-mode='work']").click();
			await box.locator("[data-composer-mode='prototype']").click();
			await box.locator("[data-composer-mode='prototype'][aria-checked='true']").waitFor(T);
			await box.locator("[data-composer-mode='work']").click();
		}),
	);
});

describe("Attached", () => {
	test(
		"a file kept live says what happened since; Update takes the new one; everything goes to a new draft; what is kept is listed",
		journey("attached", pages, async () => {
			const container = e2e.seeded.container!;
			await put("uploads/limits.md", "about 200 MB\n");
			await e2e.api("alex", `/v1/containers/${container.id}/attachments/from-origin`, { json: { origin: "uploads/limits.md", keptAs: "live", addedBecause: "It links this file" } });
			await alex.goto(`${base()}/c/${container.slug}?tab=attached`, { waitUntil: "domcontentloaded" });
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

			// Add to a new draft.
			await alex.locator("[data-attached-to-draft] button").click();
			await alex.locator("[data-draft-bar='collect'] [data-resource]").first().waitFor(T);
			await alex.locator("[data-draft-discard] button").click();
			await navSection(alex, "projects");
		}),
	);
});
