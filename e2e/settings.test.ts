import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Locator, Page, Route } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { CANVAS_READY, journey, openCanvas, setRole, showProjects, toast, moreItem } from "./helpers.ts";

/**
 * The workspace settings dialog: its tabs and their addresses, the settings the old dialog had, limits,
 * usage (the real answer of a runner without containers, and a stubbed one from a runner with them),
 * processes with a kill, and closed projects: reopened, deleted one by one and all at once.
 * One journey; later tests build on earlier ones.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let org: string;
let slug: string;
let workspaceId: string;
/** The seeded project ("Bulk select for assets"). */
let project: { id: string; slug: string };

beforeAll(async () => {
	e2e = await startE2E();
	org = e2e.seeded.org.slug;
	slug = e2e.seeded.workspace!.slug;
	workspaceId = e2e.seeded.workspace!.id;
	project = e2e.seeded.container!;
	alex = await openCanvas(e2e, "alex");
	hannah = await openCanvas(e2e, "hannah");
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 15_000 };
const pages = () => [alex, hannah];
const dialog = (page: Page) => page.locator("[data-dialog='workspace-settings']");
/** A tab by its label (Projects carries the number of closed projects after it). */
const tab = (page: Page, name: string) => dialog(page).getByRole("tab", { name: new RegExp(`^${name}( \\d+)?$`) });
const panel = (page: Page, name: string) => dialog(page).locator(`[data-settings-panel='${name}']`);
const search = (page: Page) => new URL(page.url()).search;
/** "Settings" at the foot of the sidebar (an icon on its rail, a row when it is open) opens the dialog on General. */
const settingsButton = (page: Page) => ({ click: async () => (await moreItem(page, "settings")).click() });

/** Opens the settings at a tab by its address. */
async function openAt(page: Page, name: string): Promise<Locator> {
	await page.goto(`${e2e.baseUrl}/${org}/w/${slug}?settings=${name}`, { waitUntil: "domcontentloaded" });
	await panel(page, name).waitFor({ timeout: 20_000 });
	return panel(page, name);
}

/** Goes to a tab of the dialog that is open. */
async function show(page: Page, name: string, label: string): Promise<Locator> {
	await tab(page, label).click();
	await panel(page, name).waitFor(T);
	return panel(page, name);
}

async function closeDialog(page: Page) {
	if (!(await dialog(page).count())) return;
	await dialog(page).getByRole("button", { name: "Close settings" }).click();
	await dialog(page).waitFor({ state: "detached", ...T });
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
	const cors = { "access-control-allow-origin": e2e.baseUrl, "access-control-allow-credentials": "true", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET,POST,OPTIONS" };
	if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
	return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
}

describe("workspace settings", () => {
	test(
		"the dialog has a tab per subject; the address names the tab, a reload and a link land on it, and closing clears it",
		journey("settings-tabs", pages, async () => {
			await settingsButton(alex).click();
			await panel(alex, "general").waitFor(T);
			expect(search(alex)).toBe("?settings=general");
			expect(await dialog(alex).getByRole("tab").allInnerTexts()).toEqual(["General", "Agents", "Computers", "Resources", "Processes", "Repositories", "Access", "Field access", "Projects", "Actions"]);
			expect(await tab(alex, "General").getAttribute("aria-selected")).toBe("true");
			// The canvas under it was not torn down by the address changing.
			expect(await alex.locator(CANVAS_READY).count()).toBeGreaterThan(0);

			for (const [name, label] of [["runner", "Computers"], ["resources", "Resources"], ["processes", "Processes"], ["repositories", "Repositories"], ["projects", "Projects"], ["access", "Access"]] as const) {
				await show(alex, name, label);
				expect(search(alex)).toBe(`?settings=${name}`);
				expect(await tab(alex, label).getAttribute("aria-selected")).toBe("true");
			}
			// The arrow keys move along the tabs.
			await tab(alex, "Access").press("ArrowDown");
			await panel(alex, "field-access").waitFor(T);
			await tab(alex, "Field access").press("ArrowDown");
			await panel(alex, "projects").waitFor(T);
			await tab(alex, "Projects").press("ArrowDown");
			await panel(alex, "actions").waitFor(T);
			expect(search(alex)).toBe("?settings=actions");

			// A reload stays on the tab; Escape closes and the address is plain again.
			await alex.reload({ waitUntil: "domcontentloaded" });
			await panel(alex, "actions").waitFor({ timeout: 20_000 });
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await alex.keyboard.press("Escape");
			await dialog(alex).waitFor({ state: "detached", ...T });
			expect(search(alex)).toBe("");

			// A link to a tab opens it; a name that is no tab opens General.
			await openAt(alex, "resources");
			expect(await tab(alex, "Resources").getAttribute("aria-selected")).toBe("true");
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}?settings=nonsense`, { waitUntil: "domcontentloaded" });
			await panel(alex, "general").waitFor({ timeout: 20_000 });
			await closeDialog(alex);
			expect(search(alex)).toBe("");
		}),
		90_000,
	);

	test(
		"a phone gets the whole window and a section picker",
		journey("settings-phone", pages, async () => {
			const phone = await e2e.open("alex", `/:org/w/:workspace?settings=projects`, { width: 390, height: 844 });
			try {
				await panel(phone, "projects").waitFor({ timeout: 20_000 });
				const box = (await phone.getByRole("dialog", { name: "Workspace settings" }).boundingBox())!;
				expect([box.x, box.y, box.width, box.height]).toEqual([0, 0, 390, 844]);
				// The rail gives way to a picker that names the open section and lines up with the content.
				expect(await phone.getByRole("tablist", { name: "Settings" }).isVisible()).toBe(false);
				const picker = dialog(phone).getByRole("combobox", { name: "Section" });
				expect((await picker.innerText()).trim()).toMatch(/^Projects/);
				const box2 = (await picker.boundingBox())!;
				expect([box2.x, box2.x + box2.width]).toEqual([16, 374]);
				await picker.click();
				await phone.getByRole("option", { name: "General" }).click();
				await phone.locator("input[name='workspace-name']").waitFor(T);
				expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
			} finally {
				await phone.context().close();
			}
		}),
		60_000,
	);

	test(
		"General and Runners keep what the old dialog did: a switch is saved with Save, the home runner shows its state and machine, Move… offers the others, and a member can only look",
		journey("settings-general", pages, async () => {
			const general = await openAt(alex, "general");
			expect(await general.locator("input[name='workspace-name']").inputValue()).toBe("Asset library");
			// The default model moved to the Agents tab; crew.test.ts drives it.
			expect(await general.locator("[data-default-agent]").count()).toBe(0);
			// Nothing changed: the button says Done. A change makes it Save, and says so.
			expect(await dialog(alex).getByRole("button", { name: "Done" }).count()).toBe(1);
			const before = (await workspace()).deleteWorktreesWhenDone;
			await general.getByRole("switch", { name: "Delete project worktrees when done" }).click();
			await dialog(alex).getByText("Unsaved changes").waitFor(T);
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
			// The draft is kept while another tab shows.
			const runner = await show(alex, "runner", "Computers");
			const home = runner.locator("[data-runner-card]");
			expect(await home.getAttribute("data-online")).toBe("true");
			expect(await home.innerText()).toContain("northport-gpu-01");
			expect(await home.innerText()).toContain("Online");
			await until("the home runner's machine", () => home.innerText(), (text) => text.includes("direct · not containerized"));
			// Move… opens the picker of runners, the home one chosen, and says what a move does.
			await home.getByRole("button", { name: "Move…" }).click();
			const picker = runner.locator("[data-move-picker]");
			await picker.locator("[data-runner-choice='northport-gpu-01'] input:checked").waitFor(T);
			expect(await picker.locator("[data-move-note]").innerText()).toContain("Moving copies the workspace's files straight to the new computer");
			expect(await runner.locator("[data-no-gpu]").innerText()).toBe("This computer has no GPU.");
			// No Docker switch on a runner without Sysbox: the section says why instead of disappearing.
			expect(await runner.locator("[data-no-docker]").innerText()).toContain("direct mode");
			// Nor an Android emulator switch: the section says why.
			expect(await runner.locator("[data-no-kvm]").innerText()).toContain("direct mode");
			expect(await runner.locator("[data-kvm-toggle]").count()).toBe(0);
			await dialog(alex).getByRole("button", { name: "Save" }).click();
			await dialog(alex).waitFor({ state: "detached", ...T });
			expect(search(alex)).toBe("");
			expect((await workspace()).deleteWorktreesWhenDone).toBe(!before);
			expect(await workspace()).toMatchObject({ autoApproveSpec: false, autoPush: true, autoOpenPr: true, prProjectContext: true });

			// A member reads the same tabs; nothing in them can be changed, and there is no Archive.
			const hers = await openAt(hannah, "general");
			expect(await hers.locator("input[name='workspace-name']").isDisabled()).toBe(true);
			expect(await hers.getByRole("switch", { name: "Delete project worktrees when done" }).isDisabled()).toBe(true);
			expect(await hers.getByText("Archive workspace").count()).toBe(0);
			const herRunner = await show(hannah, "runner", "Computers");
			await herRunner.locator("[data-runner-card] [data-runner='northport-gpu-01']").waitFor(T);
			expect(await herRunner.getByRole("button", { name: "Move…" }).count()).toBe(0);
			await dialog(hannah).getByRole("button", { name: "Done" }).click();
			await dialog(hannah).waitFor({ state: "detached", ...T });
		}),
		90_000,
	);

	test(
		"Resources on a runner without containers shows the disk and says why the rest is missing",
		journey("settings-usage-direct", pages, async () => {
			const resources = await openAt(alex, "resources");
			await resources.locator("[data-usage='unsupported']").waitFor(T);
			expect(await resources.locator("[data-usage-unsupported]").innerText()).toContain("direct mode");
			expect(await resources.locator("[data-stat]").count()).toBe(0);
			// The disk is real: workspace files, repositories and the seeded project, each with its size.
			await resources.locator("[data-storage] [data-legend='workspace']").waitFor(T);
			const legend = await resources.locator("[data-storage] [data-legend]").allInnerTexts();
			expect(legend.some((line) => line.includes("Workspace files"))).toBe(true);
			expect(legend.some((line) => line.includes("Bulk select for assets"))).toBe(true);
			expect(await resources.locator("[data-storage-total]").innerText()).toMatch(/^\d+(\.\d)? (B|KB|MB|GB)$/);
			// What a limit means, and what cannot be limited.
			const text = await resources.innerText();
			expect(text).toContain("Each container of this workspace gets at most this much; work beyond it slows down or is stopped by the kernel, the rest of the machine is unaffected. Containers restart to apply it.");
			expect(await resources.locator("[data-limits-note]").innerText()).toContain("Storage cannot be capped yet");
			expect(await resources.locator("[data-limits-note]").innerText()).toContain("The GPU is all or nothing");
		}),
		60_000,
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
				// The peak of the container that went highest, and the day's memory kills with the newest command.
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
				expect(own).toContain("Workspace");
				expect(own).toContain("1.5 GB of 4 GB");
				expect(own).toContain("14 processes");
				const theirs = rows.nth(1);
				expect(await theirs.innerText()).toContain("Bulk select for assets");
				expect(await theirs.innerText()).toContain("3.9 GB of 4 GB");
				expect(await theirs.locator("[data-usage-peak]").innerText()).toBe("peak 4 GB");
				expect(await theirs.locator("[data-usage-kills]").innerText()).toBe("2 memory kills in 24 h");
				expect(await rows.nth(0).locator("[data-usage-kills]").count()).toBe(0);
				// Nearly out of memory: the meter says so in words, not by colour alone.
				expect(await theirs.locator("[data-meter='RAM']").getAttribute("data-level")).toBe("critical");
				expect(await theirs.locator("[data-meter='RAM']").innerText()).toContain("Near limit");
				expect(await rows.nth(0).locator("[data-meter='RAM']").getAttribute("data-level")).toBe("ok");

				// It is read again when the window is shown again (and when the runner reports new numbers), and the trend grows a point each time.
				const seen = reads;
				await alex.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
				await until("another reading", () => reads, (n) => n > seen, 12_000);
				expect(await resources.locator("[data-usage-measured]").innerText()).toBe("Live");
				await until("the CPU trend has a line", () => resources.locator("[data-stat='CPU'] [data-sparkline] path").count(), (n) => n === 2);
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
			expect(await cpu.locator("input").inputValue()).toBe("");
			expect(await cpu.getByRole("button", { name: "No limit" }).getAttribute("aria-pressed")).toBe("true");
			expect(await apply.isDisabled()).toBe(true);

			// A quick pick, then half a core more; memory typed in GB.
			await cpu.getByRole("button", { name: "2", exact: true }).click();
			await cpu.getByRole("button", { name: "More cpu" }).click();
			expect(await cpu.locator("input").inputValue()).toBe("2.5");
			// No preset below what a repository-wide type check needs; typed in, the field says so.
			expect(await memory.getByRole("button", { name: "2 GB", exact: true }).count()).toBe(0);
			await memory.locator("input").fill("3");
			await memory.locator("input").press("Enter");
			expect(await memory.innerText()).toContain("Type checks of larger repositories need about 4 GB.");
			// Check runs may borrow more, on top of the limit.
			const check = resources.locator("[data-limit='Check runs may use up to']");
			await check.getByRole("button", { name: "8 GB", exact: true }).click();
			await dialog(alex).getByText("Limits changed, not applied yet").waitFor(T);
			await apply.click();
			await toast(alex, "Limits saved").waitFor(T);
			await until("the limits are stored", workspace, (ws) => ws.limits.cpus === 2.5 && ws.limits.memoryMb === 3072 && ws.limits.checkMemoryMb === 8192);
			await until("nothing left to apply", () => apply.isDisabled(), Boolean);

			// They are there for the next person, who may not touch them.
			const hers = await openAt(hannah, "resources");
			expect(await hers.locator("[data-limit='CPU'] input").inputValue()).toBe("2.5");
			expect(await hers.locator("[data-limit='Memory'] input").inputValue()).toBe("3");
			expect(await hers.locator("[data-limit='CPU'] input").isDisabled()).toBe(true);
			expect(await hers.locator("[data-limit='Memory']").getByRole("button", { name: "No limit" }).isDisabled()).toBe(true);
			expect(await hers.getByRole("button", { name: "Apply limits" }).count()).toBe(0);
			expect(await hers.locator("[data-limits-note]").innerText()).toContain("Organization owners and admins set limits.");
			// The API refuses her as well.
			await expect(e2e.api("hannah", `/v1/workspaces/${workspaceId}`, { method: "PATCH", json: { limits: { cpus: 1, memoryMb: 1024 } } })).rejects.toThrow();
			expect((await workspace()).limits).toEqual({ cpus: 2.5, memoryMb: 3072, shmMb: null, checkMemoryMb: 8192 });
			await closeDialog(hannah);

			// "No limit" takes them away again.
			await cpu.getByRole("button", { name: "No limit" }).click();
			await memory.getByRole("button", { name: "No limit" }).click();
			await apply.click();
			await toast(alex, "Limits removed").waitFor(T);
			await until("no limits", workspace, (ws) => ws.limits.cpus === null && ws.limits.memoryMb === null && ws.limits.checkMemoryMb === null);
			await closeDialog(alex);
		}),
		90_000,
	);

	test(
		"Processes: a runner without containers says so; with them the list is per container and Kill asks first, then the row is gone",
		journey("settings-processes", pages, async () => {
			const processes = await openAt(alex, "processes");
			await processes.locator("[data-processes-unsupported]").waitFor(T);
			expect(await processes.locator("[data-process-table]").count()).toBe(0);
			// An owner can stop the whole runtime; it asks first, and says how many containers it stopped.
			await processes.locator("[data-stop-all]").click();
			const stopAll = alex.locator("[role='dialog']").filter({ hasText: "Stop all containers of this workspace?" });
			await stopAll.waitFor(T);
			await stopAll.getByRole("button", { name: "Stop all" }).click();
			await alex.getByText(/Stopped \d+ containers?/).first().waitFor(T);
			await until("the confirm closes", () => stopAll.count(), (n) => n === 0);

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
				expect(await row.innerText()).toContain("612 MB");
				expect(await row.innerText()).toContain("41:07");

				// Kill asks first; Cancel leaves it running.
				await row.getByRole("button", { name: "Kill process 412" }).click();
				const confirm = alex.getByRole("dialog", { name: "Kill process 412?" });
				expect(await confirm.innerText()).toContain("bun run dev --host 0.0.0.0");
				await confirm.getByRole("button", { name: "Cancel" }).click();
				await confirm.waitFor({ state: "detached", ...T });
				expect(kills).toEqual([]);
				await row.getByRole("button", { name: "Kill process 412" }).click();
				await confirm.getByRole("button", { name: "Kill process" }).click();
				await toast(alex, "Stopped process 412").waitFor(T);
				await until("the list was read again", () => table.locator("[data-process]").count(), (n) => n === 1);
				expect(kills).toEqual([{ pid: 412 }]);

				// The picker goes to a project's container; a kill there names it.
				await processes.locator("[data-process-target]").getByRole("combobox").click();
				await alex.getByRole("option", { name: "Bulk select for assets", exact: true }).click();
				const theirs = processes.locator(`[data-processes='${project.slug}']`);
				await theirs.waitFor(T);
				expect(await theirs.locator("[data-process]").evaluateAll((els) => els.map((el) => el.getAttribute("data-process")))).toEqual(["77"]);
				await theirs.getByRole("button", { name: "Kill process 77" }).click();
				await alex.getByRole("dialog", { name: "Kill process 77?" }).getByRole("button", { name: "Kill process" }).click();
				await processes.locator("[data-processes-empty]").waitFor(T);
				expect(await processes.locator("[data-processes-empty]").innerText()).toContain('Nothing is running in "Bulk select for assets"');
				expect(kills).toEqual([{ pid: 412 }, { pid: 77, container: project.slug }]);
			} finally {
				await alex.unroute(`**/v1/workspaces/${workspaceId}/processes/kill`);
				await alex.unroute(`**/v1/workspaces/${workspaceId}/processes*`);
			}
			await closeDialog(alex);
		}),
		90_000,
	);

	test(
		"Projects: closed ones are listed with when they were closed; Reopen brings one back, Close puts it away again, Delete forever removes one, and the Projects page's Manage… leads here",
		journey("settings-projects", pages, async () => {
			const first = await closedProject("Launch checklist");
			const second = await closedProject("Pricing survey");
			const third = await closedProject("Onboarding copy");

			// From the Projects page: Done → Manage closed projects opens the Projects tab, over that page.
			await showProjects(alex);
			await alex.locator("button[data-closed-section]").click();
			await alex.locator("[data-closed-manage]").click();
			const projects = panel(alex, "projects");
			await projects.waitFor(T);
			expect(search(alex)).toBe("?settings=projects");
			await until("three closed projects", () => projects.locator("[data-closed-project]").count(), (n) => n === 3);
			expect(await tab(alex, "Projects").innerText()).toContain("3");
			const open = projects.locator("[data-open-project]");
			expect(await open.evaluateAll((els) => els.map((el) => el.getAttribute("data-open-project")))).toEqual([project.slug]);
			expect(await open.first().innerText()).toContain("Bulk select for assets");
			expect(await open.first().innerText()).toContain("Draft");
			// Its size comes with the disk numbers.
			await until("the open project's size", () => open.first().innerText(), (text) => /\d (B|KB|MB|GB)/.test(text));
			const row = (ctr: Ctr) => projects.locator(`[data-closed-project='${ctr.slug}']`);
			expect(await row(first).innerText()).toContain("Launch checklist");
			expect(await row(first).innerText()).toMatch(/Closed (just now|\dm ago)/);

			// Closed projects go after the workspace's retention, 3 days for a new one; picking another saves at once.
			const retention = projects.locator("[data-closed-retention]");
			expect(await retention.getAttribute("data-closed-retention")).toBe("3");
			expect(await row(first).innerText()).toContain("deleted in 3 days");
			await retention.getByRole("combobox").click();
			await alex.getByRole("option", { name: "Delete after 30 days" }).click();
			await toast(alex, "Closed projects are deleted 30 days after closing").waitFor(T);
			await until("30 days, as saved", () => workspace(), (ws) => ws.closedProjectRetentionDays === 30);
			expect(await row(first).innerText()).toContain("deleted in 30 days");

			// Reopen: it is an open project again, for everyone.
			await row(first).getByRole("button", { name: "Reopen" }).click();
			await toast(alex, 'Reopened "Launch checklist"').waitFor(T);
			await projects.locator(`[data-open-project='${first.slug}']`).waitFor(T);
			expect(await row(first).count()).toBe(0);
			await showProjects(hannah);
			await hannah.locator(`[data-container-row='${first.slug}']`).waitFor(T);

			// Close, from the same tab: the usual confirm, and it is back among the closed ones.
			await projects.locator(`[data-open-project='${first.slug}']`).getByRole("button", { name: "Close" }).click();
			await alex.locator("[role='dialog']").filter({ hasText: 'Close project "Launch checklist"?' }).getByRole("button", { name: /^Close (project|anyway)$/ }).click();
			await row(first).waitFor(T);
			await until("it left the open ones", () => projects.locator(`[data-open-project='${first.slug}']`).count(), (n) => n === 0);

			// Delete forever: one project, after the usual confirm.
			await row(second).getByRole("button", { name: "Delete forever" }).click();
			await alex.getByRole("dialog", { name: 'Delete project "Pricing survey"?' }).getByRole("button", { name: /^Delete (project|anyway)$/ }).click();
			await toast(alex, 'Deleted project "Pricing survey"').waitFor(T);
			await until("two closed projects left", () => projects.locator("[data-closed-project]").count(), (n) => n === 2);
			expect((await closedList()).map((c) => c.title).sort()).toEqual(["Launch checklist", "Onboarding copy"]);
			expect(await row(third).count()).toBe(1);
		}),
		240_000,
	);

	test(
		"Delete all closed projects: owners only, behind a typed confirmation; a viewer can only look",
		journey("settings-purge", pages, async () => {
			// An editor sees the list and its buttons, but not "Delete all"; the API refuses her too.
			const hers = await openAt(hannah, "projects");
			await until("she sees both closed projects", () => hers.locator("[data-closed-project]").count(), (n) => n === 2);
			expect(await hers.locator("[data-closed-project]").first().getByRole("button", { name: "Reopen" }).count()).toBe(1);
			expect(await hers.locator("[data-purge]").count()).toBe(0);
			await expect(e2e.api("hannah", `/v1/workspaces/${workspaceId}/containers/purge-closed`, { method: "POST" })).rejects.toThrow();
			expect((await closedList()).length).toBe(2);

			// A viewer: no buttons at all, no processes, and nothing to save.
			await setRole(e2e, "hannah", "viewer");
			try {
				await until("she is a viewer", () => e2e.api<{ role: string }>("hannah", `/v1/workspaces/${workspaceId}`), (ws) => ws.role === "viewer");
				const viewing = await openAt(hannah, "projects");
				await until("the closed projects", () => viewing.locator("[data-closed-project]").count(), (n) => n === 2);
				expect(await viewing.getByRole("button").count()).toBe(0);
				const denied = await show(hannah, "processes", "Processes");
				await denied.locator("[data-processes-denied]").waitFor(T);
				expect(await denied.getByRole("combobox").count()).toBe(0);
				const usage = await show(hannah, "resources", "Resources");
				await usage.locator("[data-storage] [data-legend='workspace']").waitFor(T);
				expect(await usage.locator("[data-limit='CPU'] input").isDisabled()).toBe(true);
				expect(await dialog(hannah).getByRole("button", { name: "Save" }).count()).toBe(0);
				await closeDialog(hannah);
			} finally {
				await setRole(e2e, "hannah", "editor");
			}

			// The owner: the button stays off until the words are typed.
			const projects = await openAt(alex, "projects");
			await until("both closed projects", () => projects.locator("[data-closed-project]").count(), (n) => n === 2);
			await projects.locator("[data-purge]").getByRole("button", { name: "Delete all…" }).click();
			const confirm = alex.locator("[data-dialog='purge-closed']");
			await confirm.waitFor(T);
			expect(await confirm.innerText()).toContain("Delete all 2 closed projects?");
			const go = alex.getByRole("dialog", { name: "Delete all 2 closed projects?" }).getByRole("button", { name: "Delete forever" });
			expect(await go.isDisabled()).toBe(true);
			await confirm.locator("input[name='confirm-purge']").fill("delete");
			expect(await go.isDisabled()).toBe(true);
			await confirm.locator("input[name='confirm-purge']").fill("delete closed projects");
			await go.click();
			await toast(alex, "Deleted 2 closed projects").waitFor(T);
			await confirm.waitFor({ state: "detached", ...T });
			await until("no closed projects on the tab", () => projects.locator("[data-closed-project]").count(), (n) => n === 0);
			expect(await projects.locator("[data-purge]").count()).toBe(0);
			expect(await closedList()).toEqual([]);
			// The open project was not touched, and the Projects page has no closed project any more.
			expect(await projects.locator("[data-open-project]").evaluateAll((els) => els.map((el) => el.getAttribute("data-open-project")))).toEqual([project.slug]);
			await closeDialog(alex);
			await showProjects(alex);
			// Its Closed filter counts none.
			await until("no closed project on the Projects page", () => alex.locator("[data-closed-section]").getAttribute("data-closed-count"), (n) => n === "0");
		}),
		120_000,
	);

	test(
		"Access lists who can open the workspace and hands over to Share",
		journey("settings-access", pages, async () => {
			const access = await openAt(alex, "access");
			await access.locator("[data-access-members] [data-member]").first().waitFor(T);
			expect(await access.locator("[data-access-org]").innerText()).toContain("Anyone in Northport");
			expect(await access.locator("[data-member='alex@northport.dev']").innerText()).toContain("Owner");
			expect(await access.locator("[data-member='hannah@northport.dev']").innerText()).toContain("Editor");
			await access.getByRole("button", { name: "Open Share…" }).click();
			await alex.locator("[data-dialog='share'] [data-share-org-access]").waitFor(T);
			expect(await dialog(alex).count()).toBe(0);
			expect(search(alex)).toBe("");
			await alex.locator("[data-dialog='share']").getByRole("button", { name: "Done" }).click();
		}),
		60_000,
	);

	test(
		"renaming in General moves the workspace to its new address and closes the dialog; Archive stops a workspace and returns to the list",
		journey("settings-rename-archive", pages, async () => {
			const general = await openAt(alex, "general");
			await general.locator("input[name='workspace-name']").fill("Asset library v2");
			await dialog(alex).getByRole("button", { name: "Save" }).click();
			await dialog(alex).waitFor({ state: "detached", ...T });
			await alex.waitForURL(new RegExp(`/${org}/w/asset-library-v2$`), T);
			slug = "asset-library-v2";
			await until("the header shows the new name", () => alex.locator("[data-sidebar='left']").first().innerText(), (text) => text.includes("Asset library v2"));
			expect((await workspace()).name).toBe("Asset library v2");
			// Home is there at the new address, and the settings open on it.
			await alex.locator("[data-view='home']").waitFor(T);
			await settingsButton(alex).click();
			await panel(alex, "general").waitFor(T);
			expect(await panel(alex, "general").locator("input[name='workspace-name']").inputValue()).toBe("Asset library v2");
			await closeDialog(alex);

			// Archive, on a workspace made for it.
			const doomed = await e2e.api<{ id: string; slug: string }>("alex", `/v1/orgs/${e2e.seeded.org.id}/workspaces`, { json: { name: "Billing portal", runnerId: e2e.seeded.runners.online.id } });
			await until("it is set up", () => e2e.api<{ status: string }>("alex", `/v1/workspaces/${doomed.id}`), (ws) => ws.status === "ready", 60_000);
			await alex.goto(`${e2e.baseUrl}/${org}/w/${doomed.slug}?settings=general`, { waitUntil: "domcontentloaded" });
			await panel(alex, "general").waitFor({ timeout: 20_000 });
			await panel(alex, "general").getByRole("button", { name: "Archive", exact: true }).click();
			const confirm = alex.getByRole("dialog", { name: 'Archive "Billing portal"?' });
			// Cancel keeps it; the second time it goes.
			await confirm.getByRole("button", { name: "Cancel" }).click();
			await confirm.waitFor({ state: "detached", ...T });
			await panel(alex, "general").getByRole("button", { name: "Archive", exact: true }).click();
			await confirm.getByRole("button", { name: "Archive workspace" }).click();
			await alex.waitForURL(new RegExp(`/${org}$`), T);
			await toast(alex, "Archived").waitFor(T);
			expect((await e2e.api<{ status: string }>("alex", `/v1/workspaces/${doomed.id}`)).status).toBe("archived");
			await alex.goto(`${e2e.baseUrl}/${org}/w/${doomed.slug}`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-workspace-state='archived']").waitFor(T);
		}),
		120_000,
	);
});

test("the theme follows the system by default; Light or Dark in Appearance is kept in this browser and set before the first paint", async () => {
	const context = await e2e.context("alex");
	const page = await context.newPage();
	try {
		await page.emulateMedia({ colorScheme: "dark" });
		await page.goto(`${e2e.baseUrl}/account/appearance`, { waitUntil: "domcontentloaded" });
		const system = page.getByRole("radio", { name: /^System/ });
		await system.waitFor(T);
		/** How light the page's background is, 0 to 255. */
		const background = () => page.evaluate(() => Number(getComputedStyle(document.body).backgroundColor.match(/\d+/)?.[0] ?? 0));
		const theme = () => page.evaluate(() => document.documentElement.dataset.theme ?? null);
		// Nothing chosen: the system's dark.
		expect(await system.isChecked()).toBe(true);
		expect(await theme()).toBe(null);
		expect(await background()).toBeLessThan(60);

		// Light, chosen here, wins over the system and is kept in this browser.
		await page.getByRole("radio", { name: /^Light/ }).check();
		await until("the page is light", background, (v) => v > 200);
		expect(await theme()).toBe("light");
		expect(await page.evaluate(() => localStorage.getItem("yard:theme"))).toBe("light");

		// Before any of the app's code runs, the page already has it: no dark flash on load. The same browser storage in a
		// context of its own, with the app's code held back (its failing bootstrap is expected, so it is not watched).
		const bare = await e2e.browser.newContext({ storageState: await context.storageState(), colorScheme: "dark" });
		try {
			const first = await bare.newPage();
			await first.route(/\/_app\//, (route) => route.abort());
			await first.goto(`${e2e.baseUrl}/account/appearance`, { waitUntil: "domcontentloaded" });
			expect(await first.evaluate(() => document.documentElement.dataset.theme ?? null)).toBe("light");
			expect(await first.evaluate(() => Number(getComputedStyle(document.body).backgroundColor.match(/\d+/)?.[0] ?? 0))).toBeGreaterThan(200);
		} finally {
			await bare.close();
		}

		// System again: the choice is forgotten and the device decides.
		await page.reload({ waitUntil: "domcontentloaded" });
		await page.getByRole("radio", { name: /^System/ }).check();
		await until("the page follows the system again", background, (v) => v < 60);
		expect(await page.evaluate(() => localStorage.getItem("yard:theme"))).toBe(null);
	} finally {
		await context.close();
	}
}, 60_000);

test("Appearance's dyslexia-friendly font applies at once, is set before the first paint after a reload, and leaves code in the mono font", async () => {
	const context = await e2e.context("alex");
	const page = await context.newPage();
	try {
		await page.goto(`${e2e.baseUrl}/account/appearance`, { waitUntil: "domcontentloaded" });
		const fonts = page.locator("[data-appearance='font']");
		const dyslexic = fonts.getByRole("radio", { name: /^Dyslexia-friendly/ });
		await dyslexic.waitFor(T);
		expect(await fonts.getByRole("radio", { name: /^Default/ }).isChecked()).toBe(true);
		const family = (selector: string) => page.evaluate((s) => getComputedStyle(document.querySelector(s)!).fontFamily, selector);
		expect(await family("body")).toContain("Atkinson Hyperlegible Next");

		await dyslexic.check();
		await until("the interface is in OpenDyslexic", () => family("body"), (f) => f.startsWith('"OpenDyslexic"') || f.startsWith("OpenDyslexic"));
		expect(await page.evaluate(() => document.documentElement.dataset.font)).toBe("dyslexic");
		expect(await page.evaluate(() => localStorage.getItem("yard:font"))).toBe("dyslexic");
		// Code keeps the mono font.
		expect(await page.evaluate(() => {
			const code = document.createElement("code");
			code.textContent = "x";
			document.body.append(code);
			const font = getComputedStyle(code).fontFamily;
			code.remove();
			return font;
		})).toContain("Atkinson Hyperlegible Mono");

		// Before any of the app's code runs, the page already has it: no flash of the other font on load.
		const bare = await e2e.browser.newContext({ storageState: await context.storageState() });
		try {
			const first = await bare.newPage();
			await first.route(/\/_app\//, (route) => route.abort());
			await first.goto(`${e2e.baseUrl}/account/appearance`, { waitUntil: "domcontentloaded" });
			expect(await first.evaluate(() => document.documentElement.dataset.font ?? null)).toBe("dyslexic");
		} finally {
			await bare.close();
		}

		await page.reload({ waitUntil: "domcontentloaded" });
		await fonts.getByRole("radio", { name: /^Default/ }).check();
		await until("back to the default font", () => family("body"), (f) => f.includes("Atkinson Hyperlegible Next") && !f.includes("OpenDyslexic"));
		expect(await page.evaluate(() => localStorage.getItem("yard:font"))).toBe(null);
	} finally {
		await context.close();
	}
}, 60_000);

test("the settings logged no errors", () => {
	// Requests refused on purpose (a member changing limits) are logged by the browser as failed resources.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
