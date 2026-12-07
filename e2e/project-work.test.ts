import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoProject, journey, keepShot, toast, openNextStep } from "./helpers.ts";

/**
 * A project's page: the header with the next step, the context row and the work tabs at the left, the chat a column at
 * the right, the big chat from the menu. Changes: the commit picker behind "Commits and files", Changed and All
 * files, the commit box, discard, revert; numbered repositories, drag to reorder, follow-up worktrees; Files in Monaco,
 * Terminal and App as tabs, Crew from the menu; the phone's Chat button; offline saved state.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const WIDE = { width: 1440, height: 900 };
const SHOTS = join(import.meta.dir, "../../.yard/screenshots");
const shot = (p: Page, name: string) => p.screenshot({ path: join(SHOTS, `${name}.png`) });
const plain = (text: string) => text.replace(/ /g, " ");

type Repo = { linkId: string; slug: string; deployOrder: number | null; followsId: string | null; part: number | null; branch: string; base: string; autoRebase: boolean };
type Ctr = { id: string; slug: string; repos: Repo[]; status: string };
const project = () => e2e.seeded.container!;
const current = () => e2e.api<Ctr>("alex", `/v1/containers/${project().id}`);
const put = (path: string, content: string, repo = "atlas") =>
	e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/fs/file?scope=worktree&container=${project().slug}&repo=${repo}&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });

const worktree = (slug = "atlas") => alex.locator(`[data-worktree='${slug}']`);
const open = (query = "") => gotoProject(e2e, alex, project().slug, query);
/** Changes: "Commits and files" opens the commit picker and the file list beside the diff. */
const showCommits = async () => {
	const toggle = alex.locator("[data-changes-list-toggle] button");
	await toggle.waitFor(T);
	if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
	await alex.locator("[data-commit-picker]").waitFor(T);
};

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
}, 240_000);
afterAll(() => e2e?.stop());

describe("the project page", () => {
	test(
		"the header, the context row and the work at the left, the chat a column of its own at the right, the big chat from the menu, one primary button",
		journey("project-frame", () => [alex], async () => {
			await open();
			const chat = alex.locator("[data-chat-side='right'][data-chat-docked]");
			await chat.waitFor(T);
			const work = alex.locator("[data-project-work]");
			await work.waitFor(T);
			const [beside, main] = [await chat.boundingBox(), await work.boundingBox()];
			expect(main!.x + main!.width).toBeLessThanOrEqual(beside!.x + 1);
			// Its grip is its left edge, against the work.
			expect(await chat.locator("[data-chat-resize]").evaluateAll((els) => els.map((el) => el.getAttribute("data-chat-resize")))).toEqual(["left"]);
			// Dragged left it grows, dragged right it shrinks, double-clicked it goes back; the width is kept in this browser.
			const width0 = Math.round(beside!.width);
			const grip = (await chat.locator("[data-chat-resize='left']").boundingBox())!;
			const pull = async (from: number, to: number) => {
				await alex.mouse.move(from, grip.y + 300);
				await alex.mouse.down();
				await alex.mouse.move(to, grip.y + 300, { steps: 5 });
				await alex.mouse.up();
			};
			await pull(grip.x + 2, grip.x + 2 - 60);
			expect(Math.round((await chat.boundingBox())!.width)).toBe(width0 + 60);
			expect(await alex.evaluate(() => Number(localStorage.getItem("yard:project-chat-width")))).toBe(width0 + 60);
			await pull(grip.x + 2 - 60, grip.x + 2 - 20);
			expect(Math.round((await chat.boundingBox())!.width)).toBe(width0 + 20);
			await chat.locator("[data-chat-resize='left']").dblclick();
			expect(Math.round((await chat.boundingBox())!.width)).toBe(width0);
			// Folded to a slim rail, and open again; it stays mounted (the draft is kept).
			await chat.locator("[data-project-chat-fold]").click();
			await alex.locator("[data-chat-side='right'][data-chat-window='folded']").waitFor(T);
			expect(Math.round((await chat.boundingBox())!.width)).toBeLessThanOrEqual(48);
			await chat.locator("[data-project-chat-fold]").click();
			await alex.locator("[data-chat-side='right'][data-chat-window='open']").waitFor(T);

			// The header is over the work, beside the chat: the title, where it stands, Open app and the next step.
			const head = alex.locator("[data-project-header]");
			expect(await head.locator("[data-project-title]").innerText()).toBe("Bulk select for assets");
			await head.locator("[data-status-pill]").waitFor(T);
			await head.locator("[data-project-open-app]").waitFor(T);
			const headBox = (await head.boundingBox())!;
			expect(headBox.x).toBeLessThanOrEqual(main!.x + 1);
			expect(headBox.x + headBox.width).toBeLessThanOrEqual(beside!.x + 1);
			// The context row: a chip per thing the agent reads, with its kind.
			await alex.locator("[data-project-context-row] [data-project-context-chip]").first().waitFor(T);

			// The tabs are those of what exists, Overview first; Crew is in the project menu.
			const tabs = await work.locator("[data-project-tabs] a").allInnerTexts();
			const names = tabs.map((t) => t.trim().split(/[\s\d+−,]/)[0]);
			expect(names[0]).toBe("Overview");
			for (const name of ["Changes", "Files", "App"]) expect(names).toContain(name);
			expect(names).not.toContain("Crew");
			// Its spec waits for review, so it opens on Plan; Overview is one press away, and its Open Plan goes back to Plan.
			await work.locator("[data-project-panel='plan']").waitFor(T);
			await work.locator("[data-project-tabs] a", { hasText: "Overview" }).click();
			await work.locator("[data-project-overview]").waitFor(T);
			const openPlan = work.locator("[data-overview-open='plan']");
			if (await openPlan.count()) {
				await openPlan.click();
				await work.locator("[data-project-panel='plan']").waitFor(T);
				await alex.goBack();
				await work.locator("[data-project-overview]").waitFor(T);
			}

			// The next step is in the header, with at most one primary button on the page.
			await head.locator("[data-next-step]").waitFor(T);
			expect(await alex.locator("[data-view='container'] [data-next-action] button.bg-accent").count()).toBeLessThanOrEqual(1);

			// Big chat, from the project menu.
			await alex.locator("[data-project-more] button").click();
			await alex.locator("[data-project-command='big-chat']").click();
			await work.waitFor({ state: "hidden", ...T });
			await shot(alex, "project-big-chat-1440");
			await alex.locator("[data-project-more] button").click();
			await alex.locator("[data-project-command='show-work']").click();
			await work.waitFor(T);
			// The work comes back at the left of the chat.
			expect((await work.boundingBox())!.x).toBeLessThan((await chat.boundingBox())!.x);
			await shot(alex, "project-frame-1440");
		}),
		120_000,
	);

	test(
		"Changes: Uncommitted, the commit box, All changes without what is uncommitted, each commit; Changed and All files; a diff with highlighting; discard and revert",
		journey("project-changes", () => [alex], async () => {
			await put("apps/web/src/new-file.ts", "export const one: number = 1;\n");
			await put("notes-to-throw-away.md", "away\n");
			await open("?tab=changes");
			await showCommits();
			const picker = worktree().locator("[data-commit-picker]");
			await picker.locator("[data-commit-row='uncommitted']").waitFor(T);
			await worktree().and(alex.locator("[data-git-selected='uncommitted']")).waitFor(T);
			await worktree().locator("[data-file-path='apps/web/src/new-file.ts']").waitFor(T);
			// highlight.js in the diff.
			await until("highlighted diff", () => worktree().locator("[data-git-diff] .hljs-keyword").count(), (n) => n > 0, 15_000);
			await shot(alex, "project-uncommitted-1440");

			// Discard one file, after asking.
			await worktree().locator("[data-file-path='notes-to-throw-away.md']").getByRole("button", { name: /Discard/ }).click();
			await alex.getByRole("dialog").getByRole("button", { name: "Discard" }).click();
			await worktree().locator("[data-file-path='notes-to-throw-away.md']").waitFor({ state: "detached", ...T });

			// Commit the other.
			await worktree().locator("textarea").fill("Add a new file");
			await worktree().getByRole("button", { name: /^Commit/ }).click();
			await picker.locator("[data-commit-row]", { hasText: "Add a new file" }).waitFor(T);
			await picker.locator("[data-commit-row='uncommitted']").waitFor({ state: "detached", ...T });

			// All changes holds what is committed, and leaves out what is written after it.
			await put("still-uncommitted.md", "not yet\n");
			await picker.locator("[data-commit-row='uncommitted']").waitFor(T);
			await picker.locator("[data-commit-row='all']").click();
			await worktree().locator("[data-file-path='apps/web/src/new-file.ts']").waitFor(T);
			expect(await worktree().locator("[data-git-diff] [data-file-path='still-uncommitted.md']").count()).toBe(0);

			// Changed and All files.
			const files = worktree().locator("[data-changed-files]");
			await worktree().locator("[data-changes-files-head]").getByRole("tab", { name: "All files" }).click();
			await alex.locator("[data-changed-files='all']").getByText("README.md").waitFor(T);
			await worktree().locator("[data-changes-files-head]").getByRole("tab", { name: "Changed" }).click();
			await alex.locator("[data-changed-files='changed']").waitFor(T);
			expect(await files.getByText("README.md").count()).toBe(0);

			// Revert commit: another commit on top, and its file is gone from All changes.
			await picker.locator("[data-commit-row]", { hasText: "Add a new file" }).click();
			await alex.locator("[data-commit-revert] button").click();
			await alex.getByRole("dialog").getByRole("button", { name: "Revert commit" }).click();
			await picker.locator("[data-commit-row]", { hasText: /Revert/ }).waitFor(T);
			await shot(alex, "project-changes-1440");
		}),
		180_000,
	);

	test(
		"the tabs say what they hold: Changes its files changed, Context its count, Apps one badge (Live, Partial, Offline, Failed)",
		journey("project-tab-indicators", () => [alex], async () => {
			// Git counts lines in tracked files only: a line changed and two added in the README, put back at the end.
			const readme = (await e2e.api<{ content: string }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/fs/file?scope=worktree&container=${project().slug}&repo=atlas&path=README.md`)).content;
			const lines = readme.split("\n");
			await put("README.md", [`${lines[0]} (edited)`, ...lines.slice(1), "one", "two"].join("\n"));
			await until("the worktree counts the lines", current, (c) => ((c.repos[0] as unknown as { additions: number }).additions ?? 0) > 0, 60_000);
			// The apps list, answered in turn: one running and one building, then one in error, then all running.
			const app = (name: string, state: string, error: string | null = null) => ({ repo: "atlas", repoId: "rep", name, source: "workspace", spec: { kind: "service" }, overrides: null, missing: [], noWorktree: false, envIssues: 0, instance: { id: `i-${name}`, state, urls: [], sourceSha: null, runnerId: "r", startedBy: null, error, updatedAt: new Date().toISOString() } });
			let apps = [app("web", "running"), app("api", "building")];
			await alex.route(`**/v1/containers/${project().id}/apps`, (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ apps, hidden: [], runsOn: null, blocked: null }) }));
			try {
				// Changes: the files changed ("Changes 1"), not the lines: those are on the tab's own "1 file changed +2 −1".
				await open("?tab=changes");
				const tab = (id: string) => alex.locator(`[data-project-tabs] [data-tab='${id}']`);
				await until("the Changes tab's file count", () => tab("changes").innerText().catch(() => ""), (text) => /^Changes [1-9]\d*$/.test(text.replace(/\s+/g, " ").trim()));
				expect(await tab("changes").locator("[data-tab-diff]").count()).toBe(0);
				await open("?tab=overview");
				// Context: renamed from Attached, with its count.
				// Context: opened from the project menu, it shows as a tab with its count while it is.
				await open("?tab=context");
				expect((await tab("context").innerText()).replace(/\s+/g, " ").trim()).toMatch(/^Context \d+$/);
				await open("?tab=overview");
				// Apps: one running and one building is Partial, with the breakdown in its tooltip.
				const badge = tab("apps").locator("[data-tab-status] [data-status]");
				await until("Partial", () => badge.innerText().catch(() => ""), (text) => text.trim() === "Partial");
				expect(await badge.getAttribute("title")).toBe("1 of 2 running · api is building");
				await shot(alex, "project-tab-indicators-1440");
				await keepShot(alex, "project-tab-indicators");
				// On a phone the tabs wrap or scroll within the bar: the page itself is no wider than the screen.
				await alex.setViewportSize({ width: 390, height: 844 });
				await tab("changes").waitFor(T);
				expect(await alex.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
				await shot(alex, "project-tab-indicators-390");
				await alex.setViewportSize(WIDE);
				// An app in error: Failed, whatever the other does. All running: Live.
				apps = [app("web", "running"), app("api", "error", "exit code 1")];
				await open("?tab=overview");
				await until("Failed", () => badge.innerText().catch(() => ""), (text) => text.trim() === "Failed");
				expect(await badge.getAttribute("title")).toBe("api failed: exit code 1");
				apps = [app("web", "running"), app("api", "running")];
				await open("?tab=overview");
				await until("Live", () => badge.innerText().catch(() => ""), (text) => text.trim() === "Live");
				// The old address of Context still opens it.
				await open("?tab=attached");
				await alex.locator("[data-project-panel='context']").waitFor(T);
			} finally {
				await alex.unroute(`**/v1/containers/${project().id}/apps`);
				await put("README.md", readme);
			}
		}),
		150_000,
	);
	test(
		"a follow-up worktree is based on the first branch, its title says [2/2]; then numbered cards, Deploys first, and a real drag reorders them",
		journey("project-stack", () => [alex], async () => {
			await open("?tab=changes");
			const before = await current();
			expect(await alex.locator("[data-repo-cards]").count()).toBe(0);
			await showCommits();
			// What the last step left uncommitted goes first: a follow-up starts from what is committed.
			await worktree().locator("[data-commit-row='uncommitted']").click();
			await worktree().locator("textarea").fill("Keep the notes");
			await worktree().getByRole("button", { name: /^Commit/ }).click();
			await worktree().locator("[data-commit-row='uncommitted']").waitFor({ state: "detached", ...T });
			const first = before.repos.find((repo) => repo.slug === "atlas")!;
			await openNextStep(alex);
			await alex.locator("[data-follow-up] button").click();
			await toast(alex, "Follow-up worktree ready").waitFor(T);
			const after = await until("the follow-up is on the project", current, (c) => c.repos.some((repo) => repo.followsId === first.linkId));
			const second = after.repos.find((repo) => repo.followsId === first.linkId)!;
			expect(second.part).toBe(2);
			expect(second.base).toContain(first.branch);

			// The branches panel.
			const panel = alex.locator("[data-branches-panel]");
			await panel.waitFor(T);
			expect(await panel.locator(`[data-branch-row='${first.branch}'] [data-branch-title]`).innerText()).toStartWith("[1/2]");
			expect(await panel.locator(`[data-branch-row='${second.branch}'] [data-branch-title]`).innerText()).toStartWith("[2/2]");
			expect(await panel.locator(`[data-branch-row='${second.branch}'] [data-branch-base]`).innerText()).toContain(first.branch);
			await panel.getByRole("switch").click();
			await until("auto rebase off", async () => (await current()).repos.find((repo) => repo.linkId === second.linkId)!.autoRebase, (on) => !on);

			// Two worktrees: numbered cards in deploy order.
			const cards = alex.locator("[data-repo-cards]");
			await cards.waitFor(T);
			const slots = cards.locator("[data-repo-slot]");
			expect(await slots.first().locator("[data-repo-number]").innerText()).toBe("1");
			expect(await slots.first().locator("[data-repo-order]").innerText()).toBe("Deploys first");
			await shot(alex, "project-stacked-1440");

			// A real drag with the mouse swaps them; the API has the new order. The next step's panel is put away and the
			// chat docked under the work folded to one line, so the cards are in view and nothing lies over them.
			if ((await alex.locator("[data-next-panel]").count()) > 0) await alex.locator("[data-next-more] button").click();
			await alex.locator("[data-next-panel]").waitFor({ state: "detached", ...T });
			const dock = alex.locator("[data-chat-side='right'][data-chat-docked]");
			const chatWasOpen = (await dock.getAttribute("data-chat-window")) === "open";
			if (chatWasOpen) await dock.locator("[data-project-chat-fold]").click();
			await alex.locator("[data-chat-side='right'][data-chat-docked][data-chat-window='folded']").waitFor(T);
			await cards.scrollIntoViewIfNeeded();
			const firstId = await slots.first().getAttribute("data-repo-slot");
			const a = (await slots.nth(0).boundingBox())!;
			const b = (await slots.nth(1).boundingBox())!;
			await alex.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
			await alex.mouse.down();
			await alex.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2, { steps: 3 });
			await alex.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
			await alex.mouse.up();
			await until("the first deploys second now", async () => {
				const repos = (await current()).repos.filter((repo) => repo.deployOrder !== null).sort((x, y) => x.deployOrder! - y.deployOrder!);
				return repos[0]?.linkId;
			}, (id) => !!id && id !== firstId);
			await until("the card moved", () => slots.first().getAttribute("data-repo-slot"), (id) => id !== firstId);
			await shot(alex, "project-multi-1440");
			if (chatWasOpen) {
				await dock.locator("[data-project-chat-fold]").click();
				await alex.locator("[data-chat-side='right'][data-chat-docked][data-chat-window='open']").waitFor(T);
			}
		}),
		180_000,
	);

	test(
		"Files is Monaco and saves; Terminal is a tab with a shell; Apps and Crew are tabs with their data",
		journey("project-tabs", () => [alex], async () => {
			await open("?tab=files&root=atlas");
			await alex.locator("[data-file-workbench]").waitFor(T);
			await alex.click("[role=treeitem]:has-text('package.json')");
			await alex.waitForSelector("[data-file-workbench] [data-code-editor][data-ready='true'] .view-line", T);
			await alex.click(".monaco-editor .view-lines");
			await alex.keyboard.press("Control+End");
			await alex.keyboard.type("\n");
			await alex.click("[data-file-workbench] button:text-is('Save')");
			await alex.waitForSelector("[data-file-workbench][data-dirty='false']", T);
			await shot(alex, "project-files-1440");

			// The terminal is no work tab: the bottom bar opens it under the page, which it pushes up.
			expect(await alex.locator("[data-project-tabs] a", { hasText: "Terminal" }).count()).toBe(0);
			const workBefore = (await alex.locator("[data-project-work]").boundingBox())!;
			await alex.locator("[data-footer-terminal]").click();
			const terminal = alex.locator("[data-project-terminal]");
			await terminal.locator("[data-terminal-tab]").first().waitFor(T);
			await terminal.locator(".xterm").first().waitFor(T);
			await until("the work moved up", async () => (await alex.locator("[data-project-work]").boundingBox())!.height, (height) => height < workBefore.height - 100);
			await shot(alex, "project-terminal-1440");
			await alex.locator("[data-panel-close] button").click();
			await terminal.waitFor({ state: "detached", ...T });

			await alex.locator("[data-project-tabs] a", { hasText: "App" }).click();
			await alex.locator("[data-project-apps-panel]").waitFor(T);
			await alex.locator("[data-project-ports-panel]").waitFor(T);

			// Crew is in the project menu, and shows as a tab while it is open.
			await alex.locator("[data-project-more] button").click();
			await alex.locator("[data-project-view-item='crew']").click();
			await alex.locator("[data-project-crew]").waitFor(T);
			await alex.locator("[data-crew-rule]").first().waitFor(T);
		}),
		120_000,
	);

	test(
		"the project menu ends the project and the rest is where it belongs; a phone switches between chat and work with no overflow",
		journey("project-menu", () => [alex], async () => {
			await open();
			await alex.locator("[data-project-more] button").click();
			const menu = alex.getByRole("menu", { name: "Project menu" });
			expect((await menu.locator("[data-project-command]").evaluateAll((items) => items.map((item) => item.getAttribute("data-project-command"))))).toEqual(["big-chat", "move-under", "close", "delete"]);
			// The views that are not tabs: all the context and Crew. Overview is on the row, not here.
			const views = await menu.locator("[data-project-view-item]").evaluateAll((items) => items.map((item) => item.getAttribute("data-project-view-item")));
			expect(views).toContain("crew");
			expect(views).not.toContain("overview");
			await alex.keyboard.press("Escape");
			// Rename on the title, the chat log with the chat, verification with Plan, files with Files, a screenshot with Attached.
			await alex.locator("[data-project-title] button").waitFor(T);
			await alex.locator("[data-chat-more] button").first().click();
			await alex.getByRole("menu", { name: "Chat actions" }).locator("[data-chat-log-item]").waitFor(T);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-project-tabs] a", { hasText: "Plan" }).click();
			await alex.locator("[data-plan-depth] button").click();
			await alex.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
			await alex.locator("[data-project-tabs] a", { hasText: "Files" }).click();
			await alex.locator("[data-files-take] button").waitFor(T);
			await alex.locator("[data-project-more] button").click();
			await alex.locator("[data-project-view-item='context']").click();
			await alex.locator("[data-attached-screenshot]").waitFor(T);

			const phone = await e2e.open("alex", `/:org/w/:workspace/c/${project().slug}`, { width: 390, height: 844 }, { touch: true, docs: true });
			try {
				const toggle = phone.locator("[data-project-chat-toggle] button");
				await toggle.waitFor(T);
				await phone.locator("[data-project-work]").waitFor(T);
				await phone.screenshot({ path: join(SHOTS, "project-work-390.png") });
				await toggle.click();
				await phone.locator("[data-chat-side='left'][data-chat-over]").waitFor(T);
				expect(await phone.locator("[data-project-chat-toggle]").getAttribute("data-project-chat-toggle")).toBe("open");
				await phone.screenshot({ path: join(SHOTS, "project-chat-390.png") });
				const over = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
				expect(over).toBeLessThanOrEqual(0);
			} finally {
				await phone.context().close();
			}
		}),
		120_000,
	);

	test(
		"with the runner away the project shows its saved state and says so, and nothing can run",
		journey("project-offline", () => [alex], async () => {
			await open("?tab=changes");
			await e2e.stack.runner.stop();
			await alex.locator("[data-changes-saved]").waitFor({ timeout: 40_000 });
			await alex.locator("[data-changes-saved-repo='atlas']").waitFor(T);
			await alex.locator("[data-changes-offline]").waitFor(T);
			expect(plain(await alex.locator("[data-changes-offline] h3").innerText())).toBe("Changes can't load while the computer is offline");
			// Open app is off while the runner is away.
			await alex.locator("[data-project-open-app='off']").waitFor(T);
			await shot(alex, "project-offline-1440");
		}),
		120_000,
	);
});

test("the project page logged no errors", () => {
	// Answers, not faults: 409 for a terminal's direct line this runner has not, and the 5xx and 404 of reads while it is stopped.
	expect(e2e.errors.filter((line) => !/status of (409|404|5\d\d)/.test(line))).toEqual([]);
});
