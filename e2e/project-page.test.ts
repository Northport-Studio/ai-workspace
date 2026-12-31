import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoScope, journey, keepShot, makeItem, seededProject } from "./helpers.ts";

/**
 * A project's home, `/<org>/<KEY>` (`lib/project-home`): the head (the project's name and key, Playtest, Ask and the
 * split "Run locally" with its menu), where the project is stored, and the cards Prototypes, Items, Docs, Repos and
 * worktrees, Apps, Automations and Activity, each drawn from `GET /v1/projects/{project}/home`. ⌘R runs the project on
 * this computer and ⌥⌘R on the org's box (`run.local`, `run.box`); without an app to run, Run says to deploy one first.
 * "C" makes a new item here. One person, one page: later tests use what earlier ones opened.
 */
let e2e: E2E;
let alex: Page;
let project: { id: string; key: string; name: string };
let item: { id: string; key: string };
const T = { timeout: 20_000 };
const pages = () => [alex];
const ITEM_TITLE = "Keyboard: select all visible assets";

/** What the page reads, as far as these journeys check it. */
interface Home {
	project: { key: string | null; name: string; canEdit: boolean; defaultAgent: string | null };
	storage: { folder: string; yardFolder: string; docs: number; prototypes: number; apps: number };
	prototypes: { count: number; rows: { id: string; title: string }[] };
	items: { count: number; rows: { id: string; ref: string; title: string }[] };
	docs: { count: number; rows: { id: string; title: string }[] };
	worktrees: { id: string; repo: string; branch: string; container: string; pr: { url: string | null } | null }[];
	repos: { id: string; slug: string; defaultBranch: string }[];
	apps: { id: string; title: string }[];
	automations: { id: string; title: string }[];
	run: { app: { id: string } | null; local: { name: string } | null; box: { name: string } | null };
}
const readHome = () => e2e.api<Home>("alex", `/v1/projects/${project.id}/home`);

const head = () => alex.locator("[data-project-head]");
const body = () => alex.locator("[data-page='project-home']");
const card = (name: string) => body().locator(`[data-card='${name}']`);
const runMenu = () => alex.getByRole("menu", { name: `Run ${project.name}` });

async function openHome(): Promise<void> {
	await gotoScope(e2e, alex, project.key);
	await card("items").waitFor(T);
}

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	// An open item, so the Items card has a row to open.
	item = await makeItem(e2e, project.id, ITEM_TITLE);
	const context = await e2e.context("alex", undefined, { docs: true });
	alex = await context.newPage();
	await openHome();
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("the project home", () => {
	test(
		"the head, where the project is stored, and every card, as the home API has them",
		journey("project-home-cards", pages, async () => {
			const home = await readHome();
			await expect(head().innerText()).resolves.toContain(home.project.name);
			await expect(head().locator(".p-scope-key").innerText()).resolves.toBe(project.key);
			await expect(head().getByRole("button", { name: "Playtest" }).count()).resolves.toBe(1);
			await expect(head().getByRole("button", { name: home.project.defaultAgent ? `Ask ${home.project.defaultAgent}` : "Ask", exact: true }).count()).resolves.toBe(1);
			await expect(head().locator("[data-run-menu]").getByRole("button", { name: "Run locally" }).count()).resolves.toBe(1);

			// Where it is stored: its folder, Yard's own folder, and Files one press away.
			const strip = body().locator("[data-storage-strip]");
			await expect(strip.getAttribute("aria-label")).resolves.toBe(`Where ${home.project.name} is stored`);
			const stripText = await strip.innerText();
			expect(stripText).toContain(home.storage.folder);
			expect(stripText).toContain(home.storage.yardFolder);
			await expect(strip.getByRole("link", { name: "Open in Files" }).getAttribute("href")).resolves.toBe(`/${e2e.seeded.org.slug}/${project.key}/files`);

			for (const name of ["prototypes", "items", "docs", "repos", "apps", "automations", "activity"]) await expect(card(name).count()).resolves.toBe(1);

			// Items: the open count, and the item made above, linking to its page.
			expect(home.items.rows.map((r) => r.ref)).toContain(item.key);
			await expect(card("items").locator(".p-card-head").innerText()).resolves.toContain(`${home.items.count} open`);
			const row = card("items").locator("a.p-row, .p-row > a.row-link", { hasText: ITEM_TITLE });
			await expect(row.innerText()).resolves.toContain(item.key);
			await expect(row.getAttribute("href")).resolves.toBe(`/${e2e.seeded.org.slug}/${project.key}/items/${item.key}`);
			await expect(card("items").getByRole("link", { name: "New item" }).getAttribute("href")).resolves.toBe(`/${e2e.seeded.org.slug}/${project.key}/items?new=1`);

			// Docs and prototypes: their counts and rows, or their empty states.
			await expect(card("docs").locator(".p-card-head").innerText()).resolves.toContain(String(home.docs.count));
			await expect(card("docs").locator("a.p-row").count()).resolves.toBe(home.docs.rows.length);
			if (!home.docs.rows.length) await expect(card("docs").innerText()).resolves.toContain("No docs yet");
			await expect(card("prototypes").locator("a.p-row").count()).resolves.toBe(home.prototypes.rows.length);
			if (!home.prototypes.rows.length) await expect(card("prototypes").innerText()).resolves.toContain("No prototypes yet");
			await expect(card("apps").locator("a.p-row").count()).resolves.toBe(home.apps.length);
			if (!home.apps.length) await expect(card("apps").innerText()).resolves.toContain("No apps");
			await expect(card("automations").locator("a.p-row").count()).resolves.toBe(home.automations.length);

			// Repos: one row per worktree, or why there is none.
			await expect(card("repos").locator("[data-worktree]").count()).resolves.toBe(home.worktrees.length);
			if (!home.worktrees.length) await expect(card("repos").innerText()).resolves.toContain(home.repos.length ? "No worktrees" : "No repositories");
			await keepShot(alex, "project-home");
		}),
		60_000,
	);

	test(
		"Run's menu offers Run locally (⌘R), Run on box (⌥⌘R), Build for playtest and Deploy demo",
		journey("project-home-run-menu", pages, async () => {
			const home = await readHome();
			await head().locator("[data-run-menu]").getByRole("button", { name: `Run ${project.name}` }).click();
			const menu = runMenu();
			await menu.waitFor(T);
			const rows = menu.getByRole("menuitem");
			const labels = (await rows.allInnerTexts()).map((t) => t.trim());
			expect(labels.some((l) => l.startsWith("Run locally"))).toBe(true);
			expect(labels.some((l) => l.startsWith(home.run.box ? `Run on ${home.run.box.name}` : "Run on box"))).toBe(true);
			expect(labels.some((l) => l.startsWith("Build for playtest"))).toBe(true);
			expect(labels.some((l) => l.startsWith("Deploy demo"))).toBe(true);
			const local = menu.getByRole("menuitem", { name: /^Run locally/ });
			if (!home.run.app) {
				// Nothing to run yet: the row stays, disabled, and says why instead of its key.
				await expect(local.getAttribute("aria-disabled")).resolves.toBe("true");
				await expect(local.innerText()).resolves.toContain("Deploy a demo first");
			} else if ((await local.getAttribute("aria-disabled")) !== "true") {
				await expect(local.innerText()).resolves.toContain("⌘R");
			}
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", timeout: 10_000 });
		}),
		60_000,
	);

	test(
		"⌘R and ⌥⌘R are the project's Run keys: listed in the palette, and the browser does not reload",
		journey("project-home-run-keys", pages, async () => {
			const home = await readHome();
			// Both commands can run here, so the palette lists them by their titles.
			const palette = alex.locator(".p-palette[role='dialog']");
			await alex.keyboard.press("ControlOrMeta+k");
			await palette.waitFor(T);
			const search = palette.getByRole("combobox");
			await search.fill("Run locally");
			await palette.locator("[role='option']", { hasText: "Run locally" }).first().waitFor(T);
			await search.fill("Run on box");
			await palette.locator("[role='option']", { hasText: "Run on box" }).first().waitFor(T);
			await alex.keyboard.press("Escape");
			await palette.waitFor({ state: "detached", timeout: 10_000 });

			if (home.run.app) return; // A key would really move the app: what it does then is the apps journey's.
			// A marker on the window: a reload (the browser's own ⌘R) would lose it.
			await alex.evaluate(() => ((window as unknown as { __stayed: boolean }).__stayed = true));
			await body().click({ position: { x: 4, y: 4 } });
			await alex.keyboard.press("ControlOrMeta+r");
			await alex.keyboard.press("ControlOrMeta+Alt+r");
			await alex.waitForTimeout(500);
			await expect(alex.evaluate(() => (window as unknown as { __stayed?: boolean }).__stayed === true)).resolves.toBe(true);
			await expect(card("items").count()).resolves.toBe(1);
			// With nothing to run the keys do nothing: no error is shown for them.
			await expect(body().locator("[data-run-error]").count()).resolves.toBe(0);
		}),
		60_000,
	);

	test(
		"Run locally with no app says to deploy a demo first",
		journey("project-home-run-no-app", pages, async () => {
			const home = await readHome();
			if (home.run.app) return; // Only the seed without an app: running a real one is the apps journey's.
			await head().locator("[data-run-menu]").getByRole("button", { name: "Run locally", exact: true }).click();
			const error = body().locator("[data-run-error]");
			await error.waitFor(T);
			await expect(error.innerText()).resolves.toContain("Deploy a demo first");
		}),
		60_000,
	);

	test(
		"the repos card: a worktree's menu, and + Worktree per repository",
		journey("project-home-repos", pages, async () => {
			const home = await readHome();
			const tree = home.worktrees[0];
			if (tree) {
				await card("repos").locator(`[data-tree-menu='${tree.branch}']`).first().click();
				const menu = alex.getByRole("menu", { name: `Worktree ${tree.branch}` });
				await menu.waitFor(T);
				const labels = (await menu.getByRole("menuitem").allInnerTexts()).map((t) => t.trim());
				expect(labels).toContain("Open in editor");
				expect(labels).toContain("Rename branch");
				expect(labels.some((l) => l.startsWith("Open pull request"))).toBe(true);
				expect(labels.some((l) => l.startsWith("Hand to"))).toBe(true);
				expect(labels).toContain("Remove worktree");
				// Open in editor: the Code app, at that worktree.
				await menu.getByRole("menuitem", { name: "Open in editor" }).click();
				await alex.waitForURL((url) => url.pathname === `/${e2e.seeded.org.slug}/${project.key}/code` && (url.searchParams.get("root") ?? "").startsWith(`worktree:${tree.container}:`), T);
				await openHome();
			}
			const repo = home.repos[0];
			const add = card("repos").locator("[data-branch-new]");
			if (!repo) {
				await expect(add.isDisabled()).resolves.toBe(true);
				return;
			}
			await add.click();
			const menu = alex.getByRole("menu", { name: "New worktree" });
			await menu.waitFor(T);
			const from = `From ${repo.defaultBranch} in ${repo.slug}`;
			await expect(menu.getByRole("menuitem").allInnerTexts()).resolves.toContain(from);
			// A worktree belongs to an item: the row starts a new item in that repository.
			await menu.getByRole("menuitem", { name: from }).click();
			await alex.waitForURL((url) => url.pathname.endsWith(`/${project.key}/items`) && url.searchParams.get("new") === "1" && url.searchParams.get("repo") === repo.slug, T);
			await openHome();
		}),
		90_000,
	);

	test(
		"Ask opens the right panel on Ask; C makes a new item; an item's row opens its page",
		journey("project-home-actions", pages, async () => {
			await head().getByRole("button", { name: /^Ask/ }).click();
			const ask = alex.locator("[data-mount='right-panel']").getByRole("tab", { name: "Ask", exact: true });
			await ask.waitFor(T);
			await until("the Ask tab is the one shown", () => ask.getAttribute("aria-selected"), (v) => v === "true");
			await alex.keyboard.press("Escape");

			// "New" (C) here is a new item of this project.
			await body().click({ position: { x: 4, y: 4 } });
			await alex.keyboard.press("c");
			await alex.waitForURL((url) => url.pathname === `/${e2e.seeded.org.slug}/${project.key}/items` && url.searchParams.get("new") === "1", T);

			await openHome();
			await card("items").locator("a.p-row, .p-row > a.row-link", { hasText: ITEM_TITLE }).click();
			await alex.locator(`[data-item-page='${item.key}']`).waitFor(T);
			expect(new URL(alex.url()).pathname).toBe(`/${e2e.seeded.org.slug}/${project.key}/items/${item.key}`);
		}),
		60_000,
	);

	test(
		"the tab is titled after the project",
		journey("project-home-title", pages, async () => {
			await openHome();
			await until("the tab is titled after the project", () => alex.title(), (t) => t === `${project.name} · Yard`);
		}),
		30_000,
	);
});
