import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, moreItem, openCanvas, showProjects } from "./helpers.ts";

/**
 * Monitors drafted on a board, merged from a project, and linked to files.
 *
 * "Add", then "Monitor" opens Draft monitors; the scripted agent (`docker/box/fake-agent.ts`) runs the real
 * `yard flow|cron|env … --draft --sheet --source` commands the fixed instructions give, so draft blocks appear on the
 * tab, connected to their repository. Two are ready and are turned on from the line above the board; one needs a
 * secret, which is typed under "Needs you", sealed, and in no chat message. A project's agent makes a flow, which
 * waits in the project until it is merged from the Monitors page. A commit to a linked file raises "1 linked file
 * changed" on the flow's row and page without touching its status, and "Still correct" clears it.
 */
let e2e: E2E;
let board: Page;
/** The page a journey opened beside the board, for the picture a failure leaves. */
let beside: Page | undefined;
let ws = "";
const target = Bun.serve({ port: 0, fetch: (req) => (new URL(req.url).pathname === "/health" ? Response.json({ ok: true }) : new Response("not found", { status: 404 })) });
const HOST = `http://127.0.0.1:${target.port}`;
const SECRET = "s3cr3t-check-user-pw";

interface Draft {
	id: string;
	name: string;
	liveAt: string | null;
	ready: boolean;
	missing: string[];
	containerId: string | null;
	changedCount: number;
	health?: string;
	active?: boolean;
	nextRunAt?: string | null;
	sources: { repo: string; path: string; changed: boolean; commit: { author: string | null } | null }[];
}
const flows = async () => (await e2e.api<{ flows: Draft[] }>("alex", `/v1/workspaces/${ws}/monitors/flows`)).flows;
const crons = async () => (await e2e.api<{ monitors: Draft[] }>("alex", `/v1/workspaces/${ws}/monitors/cron`)).monitors;
const environments = async () => (await e2e.api<{ environments: Draft[] }>("alex", `/v1/workspaces/${ws}/monitors/environments`)).environments;

async function git(cwd: string, ...args: string[]): Promise<string> {
	const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_AUTHOR_NAME: "Hannah Lee", GIT_AUTHOR_EMAIL: "hannah@northport.dev", GIT_COMMITTER_NAME: "Hannah Lee", GIT_COMMITTER_EMAIL: "hannah@northport.dev" } });
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	if ((await proc.exited) !== 0) throw new Error(`git ${args.join(" ")}: ${err}`);
	return out.trim();
}

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	board = await openCanvas(e2e, "alex", { width: 1440, height: 900 });
}, 120_000);
afterAll(async () => {
	target.stop(true);
	await e2e?.stop();
});

describe("draft monitors", () => {
	test(
		"Add, then Monitor: the agent drafts flows, a cron monitor and an environment on the tab; two are turned on, one gets its secret under Needs you",
		journey("monitor-drafts-board", () => [board], async () => {
			await board.locator("[data-canvas-toolbar] [data-tool='add']").click();
			await board.locator("[data-add-menu] [data-add='monitor']").click();
			const dialog = board.locator("[data-draft-monitors-dialog]");
			await dialog.waitFor({ timeout: 10_000 });
			// The workspace's repository is ticked, the three kinds too, and the drafts go on the open tab.
			await dialog.locator("[data-draft-repo='northport/atlas'] [role='checkbox'][aria-checked='true']").waitFor({ timeout: 10_000 });
			expect(await dialog.locator("[data-draft-kind] [role='checkbox'][aria-checked='true']").count()).toBe(3);
			await dialog.getByLabel("Anything else").fill(`host ${HOST}`);
			await keepShot(board, "impl-monitors-draft-dialog");
			await dialog.getByRole("button", { name: "Draft monitors", exact: true }).click();
			await dialog.waitFor({ state: "detached", timeout: 15_000 });

			// The asking is a project of its own, in the background. The agent says there what it drafted.
			const asked = await until("the project that asks", async () => (await e2e.api<{ containers: { id: string; title: string }[] }>("alex", `/v1/workspaces/${ws}/containers`)).containers.find((c) => c.title === "Draft monitors"), (c) => !!c, 15_000);
			const talk = () => e2e.api<{ messages: { role: string; text: string }[] }>("alex", `/v1/workspaces/${ws}/chat?container=${asked!.id}`);
			await until("what it drafted", talk, (chat) => chat.messages.some((m) => m.text.includes("Nothing runs until you turn a draft on.")), 60_000);
			// The chat shows one sentence under the person's name, with their own line; the instructions went to the agent, not into the chat.
			const said = (await talk()).messages.filter((m) => m.role === "user").map((m) => m.text);
			expect(said.some((text) => text.includes("Draft monitors for atlas: flows, cron monitors and environments, in "))).toBe(true);
			expect(said.some((text) => text.includes("Create each one as a draft on this tab"))).toBe(false);
			await until("the four drafts", async () => [...(await flows()), ...(await crons()), ...(await environments())].filter((m) => !m.liveAt).length, (n) => n === 4, 30_000);
			// The drafts are in a column of their own: the board is fitted so they are on screen (a block off screen is not drawn).
			await board.setViewportSize({ width: 1440, height: 1500 });
			await board.locator("[data-view='canvas']").getByRole("button", { name: "Fit" }).click();
			// Draft blocks arrive: dashed, with the word Draft, where each came from, and Ready or what it needs.
			const flowBlock = (name: string) => board.locator("[data-flow-block][data-draft]").filter({ hasText: name });
			await flowBlock("API health").locator("[data-draft-footer='ready']").waitFor({ timeout: 60_000 });
			await flowBlock("Sign in").locator("[data-draft-footer='needs']").waitFor({ timeout: 30_000 });
			await board.locator("[data-cron-block][data-draft]").filter({ hasText: "Nightly cleanup" }).locator("[data-draft-footer='ready']").waitFor({ timeout: 30_000 });
			const envBlock = board.locator("[data-environment-block][data-draft]").filter({ hasText: "production" });
			await envBlock.locator("[data-draft-footer='needs']").waitFor({ timeout: 30_000 });
			expect(await flowBlock("API health").locator("[data-draft-summary]").innerText()).toMatch(/^1 step, every 5 min\. From (README\.md|package\.json) and 1 more file in atlas\.$/);
			expect(await flowBlock("Sign in").locator("[data-draft-footer]").innerText()).toContain("Needs 1 value");
			// A draft has no schedule, no URL and never ran.
			const made = await flows();
			expect(made.filter((f) => !f.liveAt).map((f) => f.name).sort()).toEqual(["API health", "Sign in"]);
			expect(made.find((f) => f.name === "Sign in")).toMatchObject({ ready: false, missing: ["CHECK_USER_PASSWORD"], nextRunAt: null });
			expect(made.find((f) => f.name === "API health")).toMatchObject({ ready: true, missing: [] });

			// One line above the board: four drafts, two ready.
			const line = board.locator("[data-drafts-line]");
			await until("the drafts line", () => line.getAttribute("data-drafts").catch(() => null), (n) => n === "4", 15_000);
			expect(await line.getAttribute("data-drafts-ready")).toBe("2");
			await board.setViewportSize({ width: 1440, height: 900 });
			await keepShot(board, "impl-monitors-board-drafts");
			await board.setViewportSize({ width: 1440, height: 1500 });
			await line.getByRole("button", { name: "Turn on 2 ready" }).click();
			await until("two are live", async () => [...(await flows()), ...(await crons())].filter((m) => m.liveAt).map((m) => m.name).sort(), (names) => names.join() === "API health,Nightly cleanup", 15_000);
			await until("the line counts what is left", () => line.getAttribute("data-drafts").catch(() => null), (n) => n === "2", 15_000);
			expect(await board.locator("[data-flow-block]").filter({ hasText: "API health" }).getAttribute("data-draft")).toBeNull();

			await board.setViewportSize({ width: 1440, height: 900 });
			// "Open" on the flow that needs a value: the secret is a password field under "Needs you".
			await flowBlock("Sign in").getByRole("button", { name: "Open" }).click();
			const panel = board.locator("[data-monitor-draft]");
			await panel.locator("[data-needs-you='1']").waitFor({ timeout: 10_000 });
			await panel.locator("[data-draft-steps]").getByText("Sign in").first().waitFor();
			const field = panel.locator("[data-missing-value='CHECK_USER_PASSWORD'] input");
			expect(await field.getAttribute("type")).toBe("password");
			await keepShot(board, "impl-monitors-draft-open");
			await field.fill(SECRET);
			await panel.getByRole("button", { name: "Save and run once" }).click();
			await panel.locator("[data-draft-run='passed']").waitFor({ timeout: 30_000 });
			// Nothing is missing now: it can be turned on, and the secret is not echoed anywhere in the panel.
			await panel.locator("[data-needs-you='0']").waitFor({ timeout: 10_000 });
			expect(await panel.innerText()).not.toContain(SECRET);
			await panel.getByRole("button", { name: "Turn on", exact: true }).click();
			await panel.waitFor({ state: "detached", timeout: 15_000 });
			await until("Sign in is live", async () => (await flows()).find((f) => f.name === "Sign in")?.liveAt ?? null, (at) => !!at, 15_000);

			// The secret is sealed: the API never gives it back, and no chat message carries it.
			const env = (await environments()).find((e) => e.name === "production")!;
			expect(JSON.stringify(env)).not.toContain(SECRET);
			const chats = await e2e.api<{ chats: { id: string }[] }>("alex", `/v1/workspaces/${ws}/chats?container=${asked!.id}`);
			for (const chat of chats.chats) expect(JSON.stringify(await e2e.api("alex", `/v1/chats/${chat.id}`))).not.toContain(SECRET);
		}),
		180_000,
	);

	test(
		"the Monitors page lists the tab that still has a draft and what runs; a linked file that changes raises a notice that Still correct clears",
		journey("monitor-drafts-linked", () => [board, beside], async () => {
			const page = (beside = await e2e.open("alex", "/:org/w/:workspace/monitors", { width: 1440, height: 900 }));
			{
				// The environment is still a draft on its tab: the page says so in one line, and "Review drafts" lists where it waits.
				const banner = page.locator("[data-view='monitors'] [data-drafts-banner='1']");
				await banner.waitFor({ timeout: 20_000 });
				expect((await banner.innerText()).replace(/\s+/g, " ")).toContain("The agent wrote 1 draft check");
				expect(await page.locator("[data-monitors-group='drafts'] [data-drafts-tab]").count()).toBe(0);
				await banner.getByRole("button", { name: "Review drafts" }).click();
				await until("the Drafts filter is on", () => page.locator("[data-view='monitors']").getAttribute("data-monitors-filter"), (filter) => filter === "drafts");
				// One row, with its count and its action.
				const tab = page.locator("[data-monitors-group='drafts'] [data-drafts-tab]");
				await tab.waitFor({ timeout: 20_000 });
				await tab.getByRole("link", { name: "Open docs" }).waitFor();
				expect(await tab.locator("[data-monitor-detail]").innerText()).toContain("1 environment. 1 ready.");
				// The sidebar says how many wait, beside Monitors.
				expect(await (await moreItem(page, "monitors")).innerText()).toContain("unconfigured");
				await page.keyboard.press("Escape");
				// What runs is under the Running filter.
				await page.locator("[data-monitors-filters]:visible").getByRole("tab", { name: /^Running/ }).click();
				const health = (await flows()).find((f) => f.name === "API health")!;
				const row = page.locator(`[data-monitors-group='running'] [data-flow-row='${health.id}']`);
				await row.waitFor({ timeout: 10_000 });
				expect(await row.locator("[data-changed-files]").count()).toBe(0);
				const before = await e2e.api<Draft>("alex", `/v1/monitors/flows/${health.id}`);

				// Someone commits to a file the flow was written from.
				const seed = mkdtempSync(join(tmpdir(), "yard-e2e-linked-"));
				await git(seed, "clone", "-q", e2e.seeded.remotes!.atlas!, "atlas");
				writeFileSync(join(seed, "atlas", "package.json"), '{\n  "name": "atlas",\n  "private": true,\n  "scripts": {\n    "dev": "vite dev --port 5173"\n  }\n}\n');
				await git(join(seed, "atlas"), "add", "-A");
				await git(join(seed, "atlas"), "commit", "-q", "-m", "Run the dev server on 5173");
				await git(join(seed, "atlas"), "push", "-q", "origin", "HEAD:main");
				// The page asks for the fetch when it opens; the fetch is throttled, so it is asked for until it ran.
				await until(
					"the changed file",
					async () => {
						await e2e.api("alex", `/v1/workspaces/${ws}/repos/${e2e.seeded.repos!.atlas!.id}/fetch`, { method: "POST", json: {} }).catch(() => null);
						return (await e2e.api<Draft>("alex", `/v1/monitors/flows/${health.id}`)).changedCount;
					},
					(n) => n === 1,
					90_000,
				);

				// The row says so in a chip; the flow's status is what it was.
				await row.locator("[data-changed-files='1']").waitFor({ timeout: 15_000 });
				await keepShot(page, "impl-monitors-page");
				const after = await e2e.api<Draft>("alex", `/v1/monitors/flows/${health.id}`);
				expect({ health: after.health, active: after.active, liveAt: after.liveAt }).toEqual({ health: before.health, active: before.active, liveAt: before.liveAt });
				expect(after.sources.find((s) => s.path === "package.json")).toMatchObject({ changed: true, commit: { author: "Hannah Lee" } });

				// Its page: the sentence, the file with who changed it, the two actions, and the linked files.
				await row.locator("[data-monitor-name]").click();
				const notice = page.locator("[data-view='flow'] section[data-changed-files='1']");
				await notice.waitFor({ timeout: 15_000 });
				expect(await notice.locator("[data-changed-file='package.json']").innerText()).toContain("changed by Hannah Lee");
				await notice.getByRole("button", { name: "Ask the agent to check" }).waitFor();
				await keepShot(page, "impl-monitors-flow-changed");
				expect(await page.locator("[data-linked-files] [data-linked-file='package.json']").getAttribute("data-linked-state")).toBe("changed");
				expect(await page.locator("[data-linked-files] [data-linked-file='README.md']").getAttribute("data-linked-state")).toBe("unchanged");
				// The block on the board says it too.
				await board.locator("[data-flow-block]").filter({ hasText: "API health" }).locator("[data-changed-files='1']").waitFor({ timeout: 15_000 });

				// "Ask the agent to check" starts a project of its own, with the flow as context and the change named.
				await notice.getByRole("button", { name: "Ask the agent to check" }).click();
				await page.waitForURL(/\/c\/check-api-health/, { timeout: 15_000 });
				await page.locator("[data-sidebar='right'] [data-chat-message='user']").first().waitFor({ timeout: 15_000 });
				const checking = page.locator("[data-sidebar='right'] [data-chat-message='user']").first();
				expect(await checking.innerText()).toContain("package.json in northport/atlas");
				expect(await checking.innerText()).toContain(`yard flow show ${health.id}`);
				const chatId = await page.locator("[data-sidebar='right'][data-chat-id]").getAttribute("data-chat-id");
				const told = await e2e.api<{ messages: { role: string; context: { title: string }[] }[] }>("alex", `/v1/chats/${chatId}`);
				expect(told.messages.find((m) => m.role === "user")!.context.map((c) => c.title)).toContain("API health");
				await page.goBack({ waitUntil: "domcontentloaded" });
				await notice.waitFor({ timeout: 15_000 });


				// "Still correct" clears it, here and on the board.
				await notice.getByRole("button", { name: "Still correct" }).click();
				await notice.waitFor({ state: "detached", timeout: 15_000 });
				expect((await e2e.api<Draft>("alex", `/v1/monitors/flows/${health.id}`)).changedCount).toBe(0);
				await until("the block's notice goes", () => board.locator("[data-flow-block]").filter({ hasText: "API health" }).locator("[data-changed-files]").count(), (n) => n === 0, 15_000);

				// A file is unlinked and linked again by hand.
				const files = page.locator("[data-linked-files]");
				await files.getByRole("button", { name: "Unlink README.md" }).click();
				await files.locator("[data-linked-file='README.md']").waitFor({ state: "detached", timeout: 10_000 });
				await files.getByRole("button", { name: "Link a file" }).click();
				await files.getByPlaceholder("Find a file in a repository").fill("UserTable");
				await files.locator("[data-link-file-picker]").getByText("apps/web/src/users/UserTable.tsx").click();
				await files.locator("[data-linked-file='apps/web/src/users/UserTable.tsx']").waitFor({ timeout: 15_000 });
				await page.close();
			}
		}),
		240_000,
	);

	test(
		"a project's agent makes a flow: it waits in the project, and Merge on the Monitors page turns it on in the workspace and puts its block on the board",
		journey("monitor-drafts-project", () => [board, beside], async () => {
			const project = e2e.seeded.container!;
			const chats = await e2e.api<{ chats: { id: string }[] }>("alex", `/v1/workspaces/${ws}/chats?container=${project.id}`);
			const chatId = chats.chats[0]!.id;
			const flowJson = JSON.stringify({ name: "Menu endpoint", steps: [{ id: "s1", name: "Menu", method: "GET", url: `${HOST}/health`, assertions: [{ type: "status_code", expected: 200 }] }] });
			await e2e.api("alex", `/v1/chats/${chatId}/messages`, { json: { text: `@@write menu.json\n${flowJson}\n@@end\n@@yard flow create menu.json --source atlas:README.md`, provider: "fake" } });
			// In a project it is a draft of the project, whatever the command said.
			const made = await until("the project's flow", async () => (await flows()).find((f) => f.name === "Menu endpoint") ?? null, (f) => !!f, 60_000);
			expect(made).toMatchObject({ liveAt: null, containerId: project.id, ready: true });
			const outputs = await e2e.api<{ outputs: { name: string; ready: boolean; sources: { path: string }[] }[] }>("alex", `/v1/containers/${project.id}/outputs`);
			expect(outputs.outputs).toMatchObject([{ name: "Menu endpoint", ready: true, sources: [{ path: "README.md" }] }]);

			const page = (beside = await e2e.open("alex", "/:org/w/:workspace/monitors", { width: 1440, height: 900 }));
			{
				// What waits in a project is listed under the Drafts filter.
				await page.locator("[data-view='monitors'] [data-drafts-banner]").getByRole("button", { name: "Review drafts" }).click();
				const row = page.locator(`[data-monitors-group='projects'] [data-waiting-project='${project.slug}']`);
				await row.waitFor({ timeout: 20_000 });
				expect(await row.locator("[data-monitor-detail]").innerText()).toContain("1 flow. 1 ready.");
				await row.getByRole("link", { name: "Open project" }).waitFor();
				// Closing the project (from its row on the Projects page) while its flow is unmerged asks first: merge it, or delete it with the project.
				await showProjects(page);
				const item = page.locator(`[data-view='projects'] [data-container-row='${project.slug}']`);
				// The row's menu has Close project.
				await item.hover();
				await item.locator("[data-list-menu]").click();
				await page.getByRole("menuitem", { name: "Close project" }).click();
				await page.getByRole("dialog", { name: /^Close project/ }).getByRole("button", { name: /^Close (project|anyway)$/ }).click();
				const ask = page.locator("[data-unmerged-outputs='close']");
				await ask.waitFor({ timeout: 15_000 });
				await ask.getByRole("button", { name: "Merge them into the workspace" }).waitFor();
				await ask.getByRole("button", { name: "Delete them with the project" }).waitFor();
				// Neither: the project stays open, with its flow.
				await ask.getByRole("button", { name: "Cancel" }).click();
				await ask.waitFor({ state: "detached", timeout: 10_000 });
				expect((await e2e.api<{ closedAt: string | null }>("alex", `/v1/containers/${project.id}`)).closedAt).toBeNull();
				// Back on Monitors: not under Running yet.
				await (await moreItem(page, "monitors")).click();
				await page.locator("[data-view='monitors'] [data-monitors-list]").waitFor({ timeout: 20_000 });
				await page.locator("[data-view='monitors'] [data-drafts-banner]").waitFor({ timeout: 20_000 });
				expect(await page.locator(`[data-monitors-group='running'] [data-flow-row='${made!.id}']`).count()).toBe(0);
				await page.locator("[data-view='monitors'] [data-drafts-banner]").getByRole("button", { name: "Review drafts" }).click();
				await row.getByRole("button", { name: "Merge 1" }).click();
				await row.waitFor({ state: "detached", timeout: 15_000 });
				await page.locator("[data-monitors-filters]:visible").getByRole("tab", { name: /^Running/ }).click();
				await page.locator(`[data-monitors-group='running'] [data-flow-row='${made!.id}']`).waitFor({ timeout: 20_000 });
				expect(await e2e.api<Draft>("alex", `/v1/monitors/flows/${made!.id}`)).toMatchObject({ containerId: null, active: true });
				// Its block is on the board tab the project was made from.
				await until("its block on the board", async () => (await e2e.api<Draft & { docId: string | null }>("alex", `/v1/monitors/flows/${made!.id}`)).docId, (docId) => docId === `ws:${ws}`, 20_000);
				await board.locator("[data-board-view-switch] [data-board-view='list']").click();
				await board.locator("[data-list-row]").filter({ hasText: "Menu endpoint" }).waitFor({ timeout: 20_000 });
				await page.close();
			}
		}),
		180_000,
	);
});
