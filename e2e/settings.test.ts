import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Locator, Page, Route } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, seededProject, setRole, toast } from "./helpers.ts";

/**
 * A project's settings page (O1): its sections by their address, and the sections that are the old workspace
 * settings' tabs: General's switches and Archive (on API keys), usage (the real answer of a runner without containers,
 * and a stubbed one from a runner with them), limits, processes with a kill, repositories, closed projects reopened,
 * deleted one by one and all at once, and Members. The old dialog openers (`?settings=…`) land on the page (O58).
 * One journey; later tests build on earlier ones.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let org: string;
let slug: string;
let workspaceId: string;
/** The seeded project's key: its pages are `/<org>/<KEY>/…`. */
let key: string;
/** The seeded project ("Bulk select for assets"). */
let project: { id: string; slug: string };

beforeAll(async () => {
	e2e = await startE2E();
	org = e2e.seeded.org.slug;
	slug = e2e.seeded.workspace!.slug;
	workspaceId = e2e.seeded.workspace!.id;
	project = e2e.seeded.container!;
	key = (await seededProject(e2e)).key;
	alex = await (await e2e.context("alex")).newPage();
	hannah = await (await e2e.context("hannah")).newPage();
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 15_000 };
const pages = () => [alex, hannah];
/** A project section's body (the old tab's component), on the settings page. */
const panel = (page: Page, id: string) => page.locator(`[data-page='settings'] [data-settings-section='project:${id}'] [data-project-section]`);

/** Opens a project section by its address, once its session has loaded. */
async function openAt(page: Page, id: string): Promise<Locator> {
	await page.goto(`${e2e.baseUrl}/${org}/${key}/settings/${id}`, { waitUntil: "domcontentloaded" });
	const body = panel(page, id);
	await body.waitFor({ timeout: 20_000 });
	await until(`the ${id} section has loaded`, () => body.locator("[aria-busy='true']").count(), (n) => n === 0, 20_000);
	return body;
}

interface Ws {
	name: string;
	deleteWorktreesWhenDone: boolean;
	closedProjectRetentionDays: number | null;
	autoApproveSpec: boolean;
	autoPush: boolean;
	autoOpenPr: boolean;
	prProjectContext: boolean;
	limits: { cpus: number | null; memoryMb: number | null; shmMb?: number | null; checkMemoryMb?: number | null };
}
interface Ctr {
	id: string;
	slug: string;
	title: string;
	status: string;
	agentState: string;
	closedAt: string | null;
}
const workspace = () => e2e.api<Ws>("alex", `/v1/workspaces/${workspaceId}`);
const closedList = async () => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${workspaceId}/containers?closed=true`)).containers;

/** A project with a drafted spec, closed: what the Closed list is made of. */
async function closedProject(title: string): Promise<Ctr> {
	const created = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title, instructions: `${title}. Write down what was found.`, blockIds: [], repos: [] } });
	await until(`the draft of ${title}`, () => e2e.api<Ctr>("alex", `/v1/containers/${created.id}`), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
	await e2e.api("alex", `/v1/containers/${created.id}/close?force=true`, { method: "POST" });
	return created;
}

/** Answers a request the page makes to the API in the API's place (with the headers a cross-origin answer needs). */
function answer(route: Route, body: unknown) {
	const cors = { "access-control-allow-origin": e2e.baseUrl, "access-control-allow-credentials": "true", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET,POST,DELETE,OPTIONS" };
	if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
	return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
}

test(
	"the project's settings page: General by default, a section by its address and after a reload, and the old dialog's opener lands on the page",
	journey("settings-page", pages, async () => {
		const { name } = await seededProject(e2e);
		const section = (id: string) => alex.locator(`[data-page='settings'] [data-settings-section='project:${id}']`);
		await alex.goto(`${e2e.baseUrl}/${org}/${key}/settings`, { waitUntil: "domcontentloaded" });
		await section("general").waitFor({ timeout: 20_000 });
		await until("the project's name", () => section("general").getByRole("textbox", { name: "Name" }).inputValue().catch(() => ""), (v) => v === name);

		await alex.goto(`${e2e.baseUrl}/${org}/${key}/settings/members`, { waitUntil: "domcontentloaded" });
		await section("members").waitFor({ timeout: 20_000 });
		await alex.reload({ waitUntil: "domcontentloaded" });
		await section("members").waitFor({ timeout: 20_000 });
		expect(new URL(alex.url()).pathname).toBe(`/${org}/${key}/settings/members`);

		// The old workspace dialog's opener is a settings page now; nothing of the dialog is left.
		await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}?settings=processes`, { waitUntil: "domcontentloaded" });
		await alex.waitForURL((url) => url.pathname.includes("/settings") && !url.searchParams.has("settings"), T);
		await alex.locator("[data-page='settings']").waitFor({ timeout: 20_000 });
		expect(await alex.locator("[data-dialog='workspace-settings']").count()).toBe(0);
	}),
	90_000,
);

describe("the old workspace tabs, as project sections", () => {
	test(
		"Work settings: a switch is saved with Save, pull requests bring pushing with them, and a member can only look",
		journey("settings-general", pages, async () => {
			const general = await openAt(alex, "work");
			// Project-scoped: name and logo live in General only, and nothing here says "workspace".
			expect(await general.getByRole("textbox", { name: "Name" }).count()).toBe(0);
			expect(await general.locator("[data-project-logo]").count()).toBe(0);
			expect(await general.getByText(/workspace/i).count()).toBe(0);
			// Nothing changed: no Save. A change brings it.
			const save = general.getByRole("button", { name: "Save" });
			expect(await save.count()).toBe(0);
			const before = (await workspace()).deleteWorktreesWhenDone;
			await general.getByRole("switch", { name: "Delete project worktrees when done" }).click();
			await save.waitFor(T);
			// Automation: pull requests are opened for pushed branches, so that switch brings pushing with it, and pushing off takes it away.
			const push = general.getByRole("switch", { name: "Push automatically" });
			const prs = general.getByRole("switch", { name: "Open pull requests automatically" });
			expect([await push.getAttribute("aria-checked"), await prs.getAttribute("aria-checked")]).toEqual(["false", "false"]);
			await prs.click();
			expect([await push.getAttribute("aria-checked"), await prs.getAttribute("aria-checked")]).toEqual(["true", "true"]);
			await push.click();
			expect([await push.getAttribute("aria-checked"), await prs.getAttribute("aria-checked")]).toEqual(["false", "false"]);
			await prs.click();
			// Saying where pull requests come from (the project, the chat, the spec) is opt-in.
			const context = general.getByRole("switch", { name: "Say where pull requests come from" });
			expect(await context.getAttribute("aria-checked")).toBe("false");
			await context.click();
			await save.click();
			await until("it is saved", workspace, (ws) => ws.deleteWorktreesWhenDone === !before);
			expect(await workspace()).toMatchObject({ autoApproveSpec: false, autoPush: true, autoOpenPr: true, prProjectContext: true });

			// A member reads the same section; nothing in it can be changed, and there is no Archive.
			const hers = await openAt(hannah, "work");
			expect(await hers.getByRole("switch", { name: "Delete project worktrees when done" }).isDisabled()).toBe(true);
			expect(await hers.getByText("Archive project").count()).toBe(0);

			// General has the logo, next to name, key and colour.
			expect(await (await openAt(alex, "general")).locator("[data-project-logo]").count()).toBe(1);
		}),
		90_000,
	);

	test(
		"Resources on a runner with containers: tiles, a row per container with its project's title, the GPU, and it is read again when the window is shown",
		journey("settings-usage", pages, async () => {
			let reads = 0;
			await alex.route(`**/v1/workspaces/${workspaceId}/usage`, async (route) => {
				// The disk and the limits stay the real ones; what a runner with Docker would measure is added.
				const real = (await (await route.fetch()).json()) as Record<string, unknown>;
				reads++;
				await answer(route, {
					...real,
					supported: true,
					boxes: [
						{ container: null, running: true, cpuPercent: 40 + reads, memBytes: 1.5 * 2 ** 30, memLimitBytes: 4 * 2 ** 30, netRxBytes: 3 * 2 ** 30, netTxBytes: 200 * 2 ** 20, pids: 14, memPeakBytes: 2 * 2 ** 30, oomKills24h: 0, lastOomKill: null },
						{ container: project.slug, running: true, cpuPercent: 160, memBytes: 3.9 * 2 ** 30, memLimitBytes: 4 * 2 ** 30, netRxBytes: 2 ** 30, netTxBytes: 56 * 2 ** 20, pids: 31, memPeakBytes: 4 * 2 ** 30, oomKills24h: 2, lastOomKill: { command: "bun run check", at: new Date(Date.now() - 4 * 60_000).toISOString() } },
					],
					gpu: [{ name: "NVIDIA GeForce RTX 4090", utilPercent: 64, memUsedBytes: 6 * 2 ** 30, memTotalBytes: 24 * 2 ** 30 }],
				});
			});
			try {
				const resources = await openAt(alex, "resources");
				await resources.locator("[data-usage='supported']").waitFor(T);
				expect(await resources.locator("[data-stat]").evaluateAll((els) => els.map((el) => el.getAttribute("data-stat")))).toEqual(["CPU", "Memory", "Network", "Storage", "Memory kills (24 h)", "GPU (RTX 4090)"]);
				expect(await resources.locator("[data-stat='Memory']").innerText()).toContain("5.4 GB");
				expect(await resources.locator("[data-stat='Memory']").innerText()).toContain("peak 4 GB");
				const kills = resources.locator("[data-stat='Memory kills (24 h)']");
				expect(await kills.innerText()).toContain("2");
				expect(await kills.innerText()).toContain("Last: bun run check in Bulk select for assets, 4m ago");
				await kills.locator("[data-kills-limit]").click();
				await until("the memory limit is in view", () => resources.locator("[data-limit-memory]").isVisible(), Boolean);
				expect(await resources.locator("[data-stat='Network']").innerText()).toContain("↓ 4 GB");
				expect(await resources.locator("[data-stat='Network']").innerText()).toContain("↑ 256 MB");
				expect(await resources.locator("[data-usage-gpu]").innerText()).toContain("64%");
				expect(await resources.locator("[data-usage-gpu]").innerText()).toContain("6 GB of 24 GB video memory");

				// The workspace's own container first, then the project by its title.
				const rows = resources.locator("[data-usage-box]");
				expect(await rows.evaluateAll((els) => els.map((el) => el.getAttribute("data-usage-box")))).toEqual(["workspace", project.slug]);
				const own = await rows.nth(0).innerText();
				expect(own).toContain("1.5 GB of 4 GB");
				expect(own).toContain("14 processes");
				const theirs = rows.nth(1);
				expect(await theirs.innerText()).toContain("Bulk select for assets");
				expect(await theirs.locator("[data-usage-peak]").innerText()).toBe("peak 4 GB");
				expect(await theirs.locator("[data-usage-kills]").innerText()).toBe("2 memory kills in 24 h");
				// Nearly out of memory: the meter says so in words, not by colour alone.
				expect(await theirs.locator("[data-meter='RAM']").getAttribute("data-level")).toBe("critical");
				expect(await theirs.locator("[data-meter='RAM']").innerText()).toContain("Near limit");

				// It is read again when the window is shown again.
				const seen = reads;
				await alex.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
				await until("another reading", () => reads, (n) => n > seen, 12_000);
			} finally {
				await alex.unroute(`**/v1/workspaces/${workspaceId}/usage`);
			}
		}),
		90_000,
	);

	test(
		"limits: an owner sets cores and memory and they are saved; a member sees them and cannot change them",
		journey("settings-limits", pages, async () => {
			expect((await workspace()).limits).toEqual({ cpus: null, memoryMb: null, shmMb: null, checkMemoryMb: null });
			const resources = await openAt(alex, "resources");
			const cpu = resources.locator("[data-limit='CPU']");
			const memory = resources.locator("[data-limit='Memory']");
			const apply = resources.getByRole("button", { name: "Apply limits" });
			expect(await cpu.getByRole("button", { name: "No limit" }).getAttribute("aria-pressed")).toBe("true");
			expect(await apply.isDisabled()).toBe(true);

			await cpu.getByRole("button", { name: "2", exact: true }).click();
			await cpu.getByRole("button", { name: "More cpu" }).click();
			expect(await cpu.locator("input").inputValue()).toBe("2.5");
			await memory.locator("input").fill("3");
			await memory.locator("input").press("Enter");
			expect(await memory.innerText()).toContain("Type checks of larger repositories need about 4 GB.");
			await resources.locator("[data-limit='Check run limit']").getByRole("button", { name: "8 GB", exact: true }).click();
			await apply.click();
			await toast(alex, "Limits saved").waitFor(T);
			await until("the limits are stored", workspace, (ws) => ws.limits.cpus === 2.5 && ws.limits.memoryMb === 3072 && ws.limits.checkMemoryMb === 8192);

			// They are there for the next person, who may not touch them; the API refuses her as well.
			const hers = await openAt(hannah, "resources");
			expect(await hers.locator("[data-limit='CPU'] input").inputValue()).toBe("2.5");
			expect(await hers.locator("[data-limit='CPU'] input").isDisabled()).toBe(true);
			expect(await hers.getByRole("button", { name: "Apply limits" }).count()).toBe(0);
			await expect(e2e.api("hannah", `/v1/workspaces/${workspaceId}`, { method: "PATCH", json: { limits: { cpus: 1, memoryMb: 1024 } } })).rejects.toThrow();

			// "No limit" takes them away again.
			await cpu.getByRole("button", { name: "No limit" }).click();
			await memory.getByRole("button", { name: "No limit" }).click();
			await apply.click();
			await toast(alex, "Limits removed").waitFor(T);
			await until("no limits", workspace, (ws) => ws.limits.cpus === null && ws.limits.memoryMb === null && ws.limits.checkMemoryMb === null);
		}),
		90_000,
	);

	test(
		"Processes: a runner without containers says so; with them the list is per container and Kill asks first, then the row is gone",
		journey("settings-processes", pages, async () => {
			const processes = await openAt(alex, "processes");
			await processes.locator("[data-processes-unsupported]").waitFor(T);
			expect(await processes.locator("[data-process-table]").count()).toBe(0);

			const running: Record<string, { pid: number; user: string; elapsed: string; rssBytes: number; command: string }[]> = {
				"": [
					{ pid: 1, user: "yard", elapsed: "1-02:03:04", rssBytes: 4 * 2 ** 20, command: "tini -- sleep infinity" },
					{ pid: 412, user: "yard", elapsed: "41:07", rssBytes: 612 * 2 ** 20, command: "bun run dev --host 0.0.0.0" },
				],
				[project.slug]: [{ pid: 77, user: "yard", elapsed: "00:09", rssBytes: 2 ** 30, command: "node build.js" }],
			};
			const kills: unknown[] = [];
			await alex.route(`**/v1/workspaces/${workspaceId}/processes*`, (route) => answer(route, { supported: true, processes: running[new URL(route.request().url()).searchParams.get("container") ?? ""] ?? [] }));
			await alex.route(`**/v1/workspaces/${workspaceId}/processes/kill`, (route) => {
				if (route.request().method() === "POST") {
					const body = route.request().postDataJSON() as { container?: string; pid: number };
					kills.push(body);
					running[body.container ?? ""] = (running[body.container ?? ""] ?? []).filter((process) => process.pid !== body.pid);
				}
				return answer(route, { ok: true });
			});
			try {
				await processes.getByRole("button", { name: "Refresh" }).click();
				const table = processes.locator("[data-processes='workspace']");
				await table.waitFor(T);
				expect(await table.locator("[data-process]").evaluateAll((els) => els.map((el) => el.getAttribute("data-process")))).toEqual(["1", "412"]);
				const row = table.locator("[data-process='412']");
				expect(await row.innerText()).toContain("bun run dev --host 0.0.0.0");

				// Kill asks first; Cancel leaves it running.
				await row.getByRole("button", { name: "Kill process 412" }).click();
				const confirm = alex.getByRole("dialog", { name: "Kill process 412?" });
				await confirm.getByRole("button", { name: "Cancel" }).click();
				await confirm.waitFor({ state: "detached", ...T });
				expect(kills).toEqual([]);
				await row.getByRole("button", { name: "Kill process 412" }).click();
				await confirm.getByRole("button", { name: "Kill process" }).click();
				await toast(alex, "Stopped process 412").waitFor(T);
				await until("the list was read again", () => table.locator("[data-process]").count(), (n) => n === 1);
				expect(kills).toEqual([{ pid: 412 }]);
			} finally {
				await alex.unroute(`**/v1/workspaces/${workspaceId}/processes/kill`);
				await alex.unroute(`**/v1/workspaces/${workspaceId}/processes*`);
			}
		}),
		90_000,
	);

	test(
		"Repos: a repository still cloning is removed from its ⋯ menu, after a confirm that names it",
		journey("settings-repositories-remove", pages, async () => {
			const fullName = "acme/still-cloning";
			const cloning = {
				repo: { id: "rpo_cloning", slug: "still-cloning", fullName, description: null, private: true, defaultBranch: "main", parent: null, pullsTo: fullName, createdAt: new Date().toISOString() },
				status: "cloning",
				state: "cloning",
				error: null,
				progress: { phase: "receiving", percent: 45 },
				errorAt: null,
				checkedAt: null,
				head: null,
				branch: "main",
				readOnly: false,
			};
			let mounted = [cloning];
			const removed: string[] = [];
			const list = `**/v1/projects/${workspaceId}/repos`;
			const one = `**/v1/projects/${workspaceId}/repos/*`;
			await alex.route(list, (route) => (["GET", "OPTIONS"].includes(route.request().method()) ? answer(route, { repos: mounted }) : route.fallback()));
			await alex.route(one, (route) => {
				if (route.request().method() === "DELETE") {
					removed.push(new URL(route.request().url()).pathname.split("/").pop()!);
					mounted = [];
				}
				return answer(route, { ok: true });
			});
			try {
				const repositories = await openAt(alex, "repos");
				const row = repositories.locator(`[data-repository='${fullName}']`);
				await row.waitFor(T);
				expect(await row.innerText()).toContain("Cloning 45%");
				await row.getByRole("button", { name: `Actions for ${fullName}` }).click();
				await alex.locator(`[data-repository-menu-open='${fullName}']`).getByRole("menuitem", { name: "Remove from project…" }).click();
				const confirm = alex.getByRole("dialog", { name: `Remove ${fullName}?` });
				await confirm.waitFor(T);
				await confirm.getByRole("button", { name: "Remove" }).click();
				await confirm.waitFor({ state: "detached", ...T });
				await repositories.locator("[data-repositories-empty]").waitFor(T);
				expect(removed).toEqual(["rpo_cloning"]);
				expect(await repositories.locator("[data-settings-error]").count()).toBe(0);
			} finally {
				await alex.unroute(one);
				await alex.unroute(list);
			}
		}),
		60_000,
	);

	test(
		"Items: closed projects are listed with when they were closed; Reopen brings one back, Delete forever removes one, and Delete all is for owners behind a typed confirmation",
		journey("settings-projects", pages, async () => {
			const first = await closedProject("Launch checklist");
			const second = await closedProject("Pricing survey");
			const third = await closedProject("Onboarding copy");

			const projects = await openAt(alex, "items");
			await until("three closed projects", () => projects.locator("[data-closed-project]").count(), (n) => n === 3);
			const open = projects.locator("[data-open-project]");
			expect(await open.evaluateAll((els) => els.map((el) => el.getAttribute("data-open-project")))).toEqual([project.slug]);
			const row = (ctr: Ctr) => projects.locator(`[data-closed-project='${ctr.slug}']`);
			expect(await row(first).innerText()).toMatch(/Closed (just now|\dm ago)/);

			// Closed projects go after the workspace's retention; picking another saves at once.
			const retention = projects.locator("[data-closed-retention]");
			expect(await retention.getAttribute("data-closed-retention")).toBe("3");
			await retention.getByRole("combobox").click();
			await alex.getByRole("option", { name: "Delete after 30 days" }).click();
			await toast(alex, "Closed projects are deleted 30 days after closing").waitFor(T);
			await until("30 days, as saved", () => workspace(), (ws) => ws.closedProjectRetentionDays === 30);

			// Reopen: it is an open project again.
			await row(first).getByRole("button", { name: "Reopen" }).click();
			await toast(alex, 'Reopened "Launch checklist"').waitFor(T);
			await projects.locator(`[data-open-project='${first.slug}']`).waitFor(T);
			expect(await row(first).count()).toBe(0);

			// Delete forever: one project, after the usual confirm.
			await row(second).getByRole("button", { name: "Delete forever" }).click();
			await alex.getByRole("dialog", { name: 'Delete project "Pricing survey"?' }).getByRole("button", { name: /^Delete (project|anyway)$/ }).click();
			await toast(alex, 'Deleting project "Pricing survey"').waitFor(T);
			await until("one closed project left", () => projects.locator("[data-closed-project]").count(), (n) => n === 1);
			expect((await closedList()).map((c) => c.title)).toEqual(["Onboarding copy"]);

			// An editor sees the list, but not "Delete all"; the API refuses her too.
			const hers = await openAt(hannah, "items");
			await until("she sees the closed project", () => hers.locator("[data-closed-project]").count(), (n) => n === 1);
			expect(await hers.locator("[data-purge]").count()).toBe(0);
			await expect(e2e.api("hannah", `/v1/workspaces/${workspaceId}/containers/purge-closed`, { method: "POST" })).rejects.toThrow();

			// A viewer: no buttons in the section at all.
			await setRole(e2e, "hannah", "viewer");
			try {
				await until("she is a viewer", () => e2e.api<{ role: string }>("hannah", `/v1/workspaces/${workspaceId}`), (ws) => ws.role === "viewer");
				const viewing = await openAt(hannah, "items");
				await until("the closed project", () => viewing.locator("[data-closed-project]").count(), (n) => n === 1);
				expect(await viewing.getByRole("button").count()).toBe(0);
			} finally {
				await setRole(e2e, "hannah", "editor");
			}

			// The owner: the button stays off until the words are typed.
			await projects.locator("[data-purge]").getByRole("button", { name: "Delete all…" }).click();
			const confirm = alex.locator("[data-dialog='purge-closed']");
			await confirm.waitFor(T);
			const go = alex.getByRole("dialog", { name: "Delete all 1 closed projects?" }).or(alex.getByRole("dialog", { name: "Delete 1 closed project?" })).getByRole("button", { name: "Delete forever" });
			await confirm.locator("input[name='confirm-purge']").fill("delete");
			expect(await go.isDisabled()).toBe(true);
			await confirm.locator("input[name='confirm-purge']").fill("delete closed projects");
			await go.click();
			await confirm.waitFor({ state: "detached", ...T });
			await until("no closed projects", () => projects.locator("[data-closed-project]").count(), (n) => n === 0);
			expect(await closedList()).toEqual([]);
			expect(await row(third).count()).toBe(0);
		}),
		240_000,
	);

	test(
		"Members lists who can open the project",
		journey("settings-access", pages, async () => {
			const access = await openAt(alex, "members");
			await access.locator("[data-access-members] [data-member]").first().waitFor(T);
			expect(await access.locator("[data-access-org]").innerText()).toContain("Anyone in Northport");
			expect(await access.locator("[data-member='alex@northport.dev']").innerText()).toContain("Owner");
			// Hannah edits through what the organization gives everyone (or a grant of her own): either way she can edit.
			expect(await access.locator("[data-member='hannah@northport.dev']").innerText()).toMatch(/Editor|can edit/);
		}),
		60_000,
	);

	test(
		"Settings › Features turns calendar off for the org and keeps it; a project follows the org or sets its own (D5)",
		journey("settings-features", pages, async () => {
			type States = { features: { key: string; enabled: boolean; org: boolean; project: boolean | null }[] };
			const calendar = async (project?: string) => (await e2e.api<States>("alex", `/v1/orgs/${e2e.seeded.org.id}/features${project ? `?project=${project}` : ""}`)).features.find((f) => f.key === "calendar")!;
			await alex.goto(`${e2e.baseUrl}/${org}/settings/features`, { waitUntil: "domcontentloaded" });
			const orgRows = alex.locator("[data-features-section='org']");
			const row = orgRows.locator("[data-feature='calendar']");
			await row.waitFor({ timeout: 20_000 });
			expect(await orgRows.locator("[data-feature]").evaluateAll((els) => els.map((e) => e.getAttribute("data-feature")))).toEqual(["calendar", "insights", "feedback", "preview", "research"]);
			// The composer, sidebar, messages and checklist are always on: not switches.
			expect(await orgRows.locator("[data-feature='composer'], [data-feature='checklist']").count()).toBe(0);
			await row.getByRole("switch").click();
			await until("calendar is off for the org", () => calendar(), (f) => !f.enabled && !f.org);
			await alex.locator("[data-features-section='org'] [data-feature='calendar'][data-feature-on='false']").waitFor(T);

			// The project follows the org until it says otherwise.
			await alex.goto(`${e2e.baseUrl}/${org}/${key}/settings/features`, { waitUntil: "domcontentloaded" });
			const projectRow = alex.locator("[data-features-section='project'] [data-feature='calendar']");
			await projectRow.waitFor({ timeout: 20_000 });
			expect(await projectRow.getAttribute("data-feature-on")).toBe("false");
			expect((await calendar(workspaceId)).project).toBeNull();

			// Back on for the org: nothing it kept was removed.
			await e2e.api("alex", `/v1/orgs/${e2e.seeded.org.id}/features/calendar`, { method: "PUT", json: { enabled: true } });
			expect((await calendar()).enabled).toBe(true);
		}),
		60_000,
	);

	test(
		"Archive stops a project, after a confirm, and returns to the org",
		journey("settings-archive", pages, async () => {
			const doomed = await e2e.api<{ id: string; slug: string }>("alex", `/v1/orgs/${e2e.seeded.org.id}/workspaces`, { json: { name: "Billing portal", runnerId: e2e.seeded.runners.online.id } });
			await until("it is set up", () => e2e.api<{ status: string }>("alex", `/v1/workspaces/${doomed.id}`), (ws) => ws.status === "ready", 60_000);
			const home = await e2e.api<{ project: { key: string | null } }>("alex", `/v1/projects/${doomed.id}/home`);
			const doomedKey = home.project.key ?? doomed.slug;
			await alex.goto(`${e2e.baseUrl}/${org}/${doomedKey}/settings/work`, { waitUntil: "domcontentloaded" });
			const general = panel(alex, "work");
			await general.getByRole("button", { name: "Archive", exact: true }).click({ timeout: 20_000 });
			const confirm = alex.getByRole("dialog", { name: 'Archive "Billing portal"?' });
			// Cancel keeps it; the second time it goes.
			await confirm.getByRole("button", { name: "Cancel" }).click();
			await confirm.waitFor({ state: "detached", ...T });
			await general.getByRole("button", { name: "Archive", exact: true }).click();
			await confirm.getByRole("button", { name: "Archive project" }).click();
			await alex.waitForURL(new RegExp(`/${org}/all$`), T);
			expect((await e2e.api<{ status: string }>("alex", `/v1/workspaces/${doomed.id}`)).status).toBe("archived");
		}),
		120_000,
	);
});

test("the theme follows the system by default; Light or Dark in Appearance is kept in this browser and set before the first paint", async () => {
	const context = await e2e.context("alex");
	const page = await context.newPage();
	try {
		await page.emulateMedia({ colorScheme: "dark" });
		await page.goto(`${e2e.baseUrl}/${org}/settings/appearance`, { waitUntil: "domcontentloaded" });
		const system = page.getByRole("tab", { name: /^System/ });
		await system.waitFor(T);
		/** How light the page's background is, 0 to 255. */
		const background = () => page.evaluate(() => Number(getComputedStyle(document.body).backgroundColor.match(/\d+/)?.[0] ?? 0));
		const theme = () => page.evaluate(() => document.documentElement.dataset.theme ?? null);
		// Nothing chosen: the system's dark.
		expect(await system.getAttribute("aria-selected")).toBe("true");
		expect(await theme()).toBe(null);
		expect(await background()).toBeLessThan(60);

		// Light, chosen here, wins over the system and is kept in this browser.
		await page.getByRole("tab", { name: /^Light/ }).click();
		await until("the page is light", background, (v) => v > 200);
		expect(await theme()).toBe("light");
		expect(await page.evaluate(() => localStorage.getItem("yard:theme"))).toBe("light");

		// Before any of the app's code runs, the page already has it: no dark flash on load. The same browser storage in a
		// context of its own, with the app's code held back (its failing bootstrap is expected, so it is not watched).
		const bare = await e2e.browser.newContext({ storageState: await context.storageState(), colorScheme: "dark" });
		try {
			const first = await bare.newPage();
			await first.route(/\/_app\//, (route) => route.abort());
			await first.goto(`${e2e.baseUrl}/${org}/settings/appearance`, { waitUntil: "domcontentloaded" });
			expect(await first.evaluate(() => document.documentElement.dataset.theme ?? null)).toBe("light");
			expect(await first.evaluate(() => Number(getComputedStyle(document.body).backgroundColor.match(/\d+/)?.[0] ?? 0))).toBeGreaterThan(200);
		} finally {
			await bare.close();
		}

		// System again: the choice is forgotten and the device decides.
		await page.reload({ waitUntil: "domcontentloaded" });
		await page.getByRole("tab", { name: /^System/ }).click();
		await until("the page follows the system again", background, (v) => v < 60);
		expect(await page.evaluate(() => localStorage.getItem("yard:theme"))).toBe(null);
	} finally {
		await context.close();
	}
}, 60_000);

test("the settings logged no errors", () => {
	// Requests refused on purpose (a member changing limits) are logged by the browser as failed resources.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
