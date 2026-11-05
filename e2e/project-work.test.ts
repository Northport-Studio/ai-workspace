import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoProject, journey, keepShot, toast, openNextStep } from "./helpers.ts";

/**
 * A project's page: work tabs on the left, chat on the right with its head, one next step, Show the work. Changes: the
 * commit picker, Changed and All files, the commit box, discard, revert; numbered repositories, drag to reorder,
 * follow-up worktrees; Files in Monaco, Terminal and Apps as tabs; the phone's switch; offline saved state.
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

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
}, 240_000);
afterAll(() => e2e?.stop());

describe("the project page", () => {
	test(
		"the work on the left, the chat on the right with its head, Show the work toggles a big chat, one primary button",
		journey("project-frame", () => [alex], async () => {
			await open();
			const chat = alex.locator("[data-chat-side='right']");
			await chat.waitFor(T);
			const work = alex.locator("[data-project-work]");
			await work.waitFor(T);
			const [left, right] = [await work.boundingBox(), await chat.boundingBox()];
			expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x + 1);
			// Its grip is its left edge, as on every page whose chat is a column at the right.
			expect(await chat.locator("[data-chat-resize]").evaluateAll((els) => els.map((el) => el.getAttribute("data-chat-resize")))).toEqual(["left"]);
			// Dragged left it widens, dragged right it narrows, double-clicked it goes back; the width is the one every right-hand chat keeps.
			const width0 = Math.round(right!.width);
			const grip = (await chat.locator("[data-chat-resize='left']").boundingBox())!;
			const pull = async (from: number, to: number) => {
				await alex.mouse.move(from, grip.y + 300);
				await alex.mouse.down();
				await alex.mouse.move(to, grip.y + 300, { steps: 5 });
				await alex.mouse.up();
			};
			await pull(grip.x + 2, grip.x + 2 - 60);
			expect(Math.round((await chat.boundingBox())!.width)).toBe(width0 + 60);
			expect(await alex.evaluate(() => JSON.parse(localStorage.getItem("yard:frame") ?? "{}").chatSize)).toEqual({ dockWidth: width0 + 60 });
			await pull(grip.x + 2 - 60, grip.x + 2 - 20);
			expect(Math.round((await chat.boundingBox())!.width)).toBe(width0 + 20);
			await chat.locator("[data-chat-resize='left']").dblclick();
			expect(Math.round((await chat.boundingBox())!.width)).toBe(width0);
			const head = chat.locator("[data-project-header]");
			expect(await head.locator("[data-project-title]").innerText()).toBe("Bulk select for assets");
			await head.locator("[data-status-pill]").waitFor(T);
			await head.locator("[data-project-attached-count]").waitFor(T);

			// The tabs are those of what exists.
			const tabs = await work.locator("[data-project-tabs] a").allInnerTexts();
			for (const name of ["Changes", "Files", "Apps", "Crew"]) expect(tabs.map((t) => t.trim().split(/[\s\d+−,]/)[0])).toContain(name);

			// The next step floats at the bottom of the work: the top of the pane is the tabs, the content has room under it.
			const bar = work.locator("[data-next-step]");
			const pane = (await work.boundingBox())!;
			const barBox = (await bar.boundingBox())!;
			expect(barBox.y + barBox.height).toBeGreaterThan(pane.y + pane.height - 40);
			expect(barBox.height).toBeLessThanOrEqual(64);
			const panel = work.locator("[data-project-panel]");
			expect(Number.parseFloat(await panel.evaluate((el) => getComputedStyle(el).paddingBottom))).toBeGreaterThanOrEqual(barBox.height);

			// Primary buttons in the work: at most the next step.
			await work.locator("[data-next-step]").waitFor(T);
			expect(await work.locator("[data-next-step] [data-next-action] button.bg-accent").count()).toBeLessThanOrEqual(1);

			// Big chat.
			await head.getByRole("button", { name: "Big chat: put the work away" }).click();
			await work.waitFor({ state: "hidden", ...T });
			const show = chat.locator("[data-show-work] button");
			await show.waitFor(T);
			await shot(alex, "project-big-chat-1440");
			await show.click();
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
		"the tabs say what they hold: Changes its line changes as on Overview, Context its count, Apps one badge (Live, Partial, Offline, Failed)",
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
				await open("?tab=overview");
				const tab = (id: string) => alex.locator(`[data-project-tabs] [data-tab='${id}']`);
				const stats = await until("Overview's totals", () => alex.locator("[data-overview-repo='atlas'] [data-overview-stats] .font-mono").first().innerText().catch(() => ""), (text) => /\+\d+/.test(text));
				const [plus, minus] = [/\+(\d+)/.exec(stats)![1], /−(\d+)/.exec(stats)![1]];
				await until("the Changes tab's line changes", () => tab("changes").locator("[data-tab-diff]").innerText().catch(() => ""), (text) => text.includes(`+${plus}`) && text.includes(`−${minus}`));
				expect(await tab("changes").locator("[data-tab-diff] .text-ok-text").count()).toBe(1);
				expect(await tab("changes").locator("[data-tab-diff] .text-danger-text").count()).toBe(1);
				expect(await tab("changes").getByRole("tab").textContent()).toContain(`${plus} lines added, ${minus} removed`);
				// Context: renamed from Attached, with its count.
				expect((await tab("context").innerText()).replace(/\s+/g, " ").trim()).toMatch(/^Context \d+$/);
				// Apps: one running and one building is Partial, with the breakdown in its tooltip.
				const badge = tab("apps").locator("[data-tab-status] [data-status]");
				await until("Partial", () => badge.innerText().catch(() => ""), (text) => text.trim() === "Partial");
				expect(await badge.getAttribute("title")).toBe("1 of 2 running · api is building");
				await shot(alex, "project-tab-indicators-1440");
				await keepShot(alex, "project-tab-indicators");
				// On a phone the tabs wrap or scroll within the bar: the page itself is no wider than the screen.
				await alex.setViewportSize({ width: 390, height: 844 });
				await tab("changes").locator("[data-tab-diff]").waitFor(T);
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

			// A real drag with the mouse swaps them; the API has the new order.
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

			await alex.locator("[data-project-tabs] a", { hasText: "Apps" }).click();
			await alex.locator("[data-project-apps-panel]").waitFor(T);
			await alex.locator("[data-project-ports-panel]").waitFor(T);

			await alex.locator("[data-project-tabs] a", { hasText: "Crew" }).click();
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
			expect((await menu.locator("[data-project-command]").evaluateAll((items) => items.map((item) => item.getAttribute("data-project-command"))))).toEqual(["close", "delete"]);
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
			await alex.locator("[data-project-attached-count]").click();
			await alex.locator("[data-attached-screenshot]").waitFor(T);

			const phone = await e2e.open("alex", `/:org/w/:workspace/c/${project().slug}`, { width: 390, height: 844 }, { touch: true, docs: true });
			try {
				const pane = phone.locator("[data-project-pane-switch]");
				await pane.waitFor(T);
				await phone.locator("[data-project-work]").waitFor(T);
				await phone.screenshot({ path: join(SHOTS, "project-work-390.png") });
				await pane.getByRole("tab", { name: "Chat" }).click();
				await phone.locator("[data-chat-side='right']").waitFor(T);
				await phone.locator("[data-project-work]").waitFor({ state: "hidden", ...T });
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
			await alex.locator("[data-view-state='offline']").waitFor(T);
			expect(plain(await alex.locator("[data-view-state='offline']").innerText())).toContain("offline");
			await shot(alex, "project-offline-1440");
		}),
		120_000,
	);
});

test("the project page logged no errors", () => {
	// Answers, not faults: 409 for a terminal's direct line this runner has not, and the 5xx and 404 of reads while it is stopped.
	expect(e2e.errors.filter((line) => !/status of (409|404|5\d\d)/.test(line))).toEqual([]);
});
