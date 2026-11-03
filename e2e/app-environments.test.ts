import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type FakeS3, startFakeS3 } from "../packages/shared/src/testing/index.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, setRole, toast } from "./helpers.ts";
import { StandInRunner } from "./stand-in-runner.ts";

/**
 * Environments on the workspace's Apps page (docs/hosting.md, Environments): the workspace's apps again, under a name
 * and from a branch of each repository, with no project behind them.
 *
 * A member makes "Staging" in the New environment dialog (the base branch is what it offers first), and its apps start
 * at once under addresses of their own, `<app>-staging-<workspace>.<domain>`, on a network and with data of their own,
 * while the workspace's own apps stay as they were. Opened, it lists its apps with the same actions; Stop all stops
 * them; a viewer sees it and changes nothing; Delete says the data goes, and takes the apps down with it.
 *
 * What is real: the browser, the API and the workspace's own runner, which packs the source. What stands in: the
 * runner that hosts (apps-page.test.ts has the same), DNS (a table here) and the bucket.
 */

/** The TXT records "DNS" has: a domain is verified once its record is here. */
const txt = new Map<string, string>();
const realDns = await import("node:dns/promises");
mock.module("node:dns/promises", () => ({
	...realDns,
	resolveTxt: async (name: string) => {
		const value = txt.get(name);
		if (!value) throw Object.assign(new Error(`queryTxt ENOTFOUND ${name}`), { code: "ENOTFOUND" });
		return [[value]];
	},
}));

const DOMAIN = "apps.northport.example";
const T = { timeout: 20_000 };
/** Pictures for the report when `E2E_SHOTS` names a folder. */
const SHOTS = process.env.E2E_SHOTS;

let e2e: E2E;
let alex: Page;
let ws = "";
let slug = "";
let s3: FakeS3 | undefined;
const hosting = new StandInRunner("preview-01");

type Env = { id: string; name: string; slug: string; sources: { repo: string; branch: string | null; baseBranch: string | null; gone: boolean }[]; running: number; total: number };
const environments = async () => (await e2e.api<{ environments: Env[] }>("alex", `/v1/workspaces/${ws}/app-environments`)).environments;
const appsUrl = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace/apps")}`;
const page = (p: Page) => p.locator("[data-view='apps'][data-apps-loaded='true']");
const envRow = (p: Page, name: string) => p.locator(`[data-environment='${name}']`);
const envApp = (p: Page, env: string, ref: string) => envRow(p, env).locator(`[data-app-row="${ref}"]`);
const ownApp = (p: Page, ref: string) => p.locator(`[data-apps-repo] [data-app-row="${ref}"]`);
const text = async (target: ReturnType<Page["locator"]>) => (await target.innerText()).replace(/\s+/g, " ").trim();
const shot = async (p: Page, name: string) => {
	if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	slug = e2e.seeded.workspace!.slug;
	// Two apps of the workspace, a web app and its database.
	await e2e.api("alex", `/v1/workspaces/${ws}/apps/atlas/web`, { method: "PUT", json: { spec: { kind: "service", workdir: "apps/web", start: "bun run dev", ports: [{ name: "web", port: 5173 }], databases: [{ app: "db", env: "DATABASE_URL" }] } } });
	await e2e.api("alex", `/v1/workspaces/${ws}/apps/atlas/db`, { method: "PUT", json: { spec: { kind: "database", engine: "postgres" } } });
	// Another runner of the organization hosts, its domain verified; the source travels through the organization's bucket.
	s3 = startFakeS3("northport-files");
	await e2e.api("alex", "/v1/orgs/:org/storage", { method: "PUT", json: { kind: "r2", endpoint: s3.url, bucket: s3.bucket, accessKeyId: "key", secretAccessKey: "secret" } });
	const created = await e2e.api<{ runner: { id: string }; token: string }>("alex", "/v1/orgs/:org/runners", { json: { name: "preview-01" } });
	const base = `/v1/orgs/:org/runners/${created.runner.id}/hosting`;
	const set = await e2e.api<{ domain: { records: { type: string; value: string | null }[] } }>("alex", base, { method: "PUT", json: { enabled: true, domain: DOMAIN, acceptsWorkspaces: false } });
	txt.set(`_yard-verify.${DOMAIN}`, set.domain.records.find((record) => record.type === "TXT")!.value!);
	await e2e.api("alex", `${base}/verify`, { json: {} });
	hosting.id = created.runner.id;
	await hosting.connect(e2e.apiUrl, created.token);
	// The database's credentials are sealed to the organization's vault, which the hosting runner holds.
	await e2e.api("alex", `/v1/orgs/${e2e.seeded.org!.id}/vault/grants/${created.runner.id}`, { method: "POST", json: {} });
	await until("the runner holds the vault", () => hosting.vault.vaultIds.length, (n) => n > 0, 15_000);
	alex = await e2e.open("alex", "/:org/w/:workspace/apps");
	await page(alex).waitFor(T);
}, 120_000);
afterAll(async () => {
	hosting.close();
	await e2e?.stop();
	s3?.stop();
});

describe("environments on the Apps page", () => {
	test(
		"a member makes Staging without a project: its apps start from the base branch under addresses of their own, and the workspace's stay as they were",
		journey("app-environments", () => [alex], async () => {
			// The section, empty: what it is for, and the button.
			const section = alex.locator("[data-apps-environments]");
			expect(await text(section.locator("h2"))).toBe("Environments");
			expect(await text(section)).toContain("More copies of these apps, from a branch you choose, without a project");
			await alex.locator("[data-apps-no-environments]").waitFor(T);
			await shot(alex, "environments-empty");

			// New environment: a name, the branch of the repository (its base branch first), start now.
			await alex.locator("[data-new-environment] button").click();
			const dialog = alex.locator("[data-dialog='environment']");
			await dialog.waitFor(T);
			expect(await text(dialog)).toContain("New environment");
			const branch = dialog.locator("[data-environment-repo='atlas'] [role='combobox']");
			await until("the branches are read", () => branch.isDisabled(), (disabled) => !disabled, 15_000);
			expect(await text(branch)).toBe("main (base branch)");
			await branch.click();
			const offered = await alex.getByRole("option").allInnerTexts();
			expect(offered[0]).toBe("main (base branch)");
			await alex.keyboard.press("Escape");
			expect(await dialog.locator("[data-environment-start] [role='checkbox'], [data-environment-start] input[type='checkbox']").first().isChecked()).toBe(true);
			await dialog.getByRole("textbox").first().fill("Staging");
			await shot(alex, "environments-new-dialog");
			await dialog.getByRole("button", { name: "Create environment" }).click();
			await dialog.waitFor({ state: "detached", ...T });

			// Its row: the name, the base branch, open with its apps, which start.
			const row = envRow(alex, "staging");
			await row.waitFor(T);
			expect(await text(row.locator("[data-environment-toggle]"))).toContain("Staging");
			expect(await text(row.locator("[data-environment-branch='atlas']"))).toBe("main (base)");
			await row.locator("[data-environment-apps]").waitFor(T);
			await envApp(alex, "staging", "atlas/web").locator("[data-app-address]").waitFor(T);
			await alex.locator("[data-environment='staging'] [data-app-row='atlas/web'][data-app-state='running']").waitFor(T);
			await alex.locator("[data-environment='staging'] [data-environment-status='Running']").waitFor(T);
			const host = `web-staging-${slug}.${DOMAIN}`;
			expect(await envApp(alex, "staging", "atlas/web").locator("[data-app-address]").getAttribute("data-app-address")).toBe(host);
			await shot(alex, "environments-staging-open");

			// What the hosting runner was asked: the environment's own network and data, the workspace's base branch.
			const [env] = await environments();
			expect(env).toMatchObject({ name: "Staging", slug: "staging", sources: [{ repo: "atlas", branch: null, gone: false }], running: 2, total: 2 });
			const starts = hosting.calls.filter((c) => c.method === "app.start").map((c) => c.params);
			expect(starts.map((p) => p.app.name).sort()).toEqual(["db", "web"]);
			expect(starts.every((p) => p.app.containerId === env!.id && p.network === `yard-net-${env!.id.replace(/_/g, "-")}`)).toBe(true);
			expect(starts.find((p) => p.app.name === "web").hosts).toEqual([{ port: "web", host, visibility: "team", edge: false }]);
			expect(starts.find((p) => p.app.name === "db").volumes[0].volume).toContain(env!.id);
			const tarball = Bun.gunzipSync(new Uint8Array(await (await fetch(starts.find((p) => p.app.name === "web").source.url)).arrayBuffer()));
			expect(new TextDecoder().decode(tarball)).toContain("export function AssetGrid()");
			// The workspace's own apps were not started.
			expect(await ownApp(alex, "atlas/web").getAttribute("data-app-state")).toBe("none");

			// The same actions as the workspace's own: its logs from the row's menu.
			await envApp(alex, "staging", "atlas/web").locator("[data-app-more] button").click();
			await alex.locator("[data-app-command='logs']").click();
			await alex.locator("[data-dialog='environment-app-logs']", { hasText: "listening on 5173" }).waitFor(T);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='environment-app-logs']").waitFor({ state: "detached", ...T });

			// Stop all: both stop, and the row says so.
			await row.locator("[data-environment-action='stop']").click();
			await alex.locator("[data-environment='staging'] [data-environment-status='Stopped']").waitFor(T);
			await alex.locator("[data-environment='staging'] [data-app-row='atlas/web'][data-app-state='stopped']").waitFor(T);
			expect(hosting.calls.filter((c) => c.method === "app.stop").length).toBe(2);
		}),
		120_000,
	);

	test(
		"on a phone the section fits the screen",
		journey("app-environments-phone", () => [alex], async () => {
			await alex.setViewportSize({ width: 390, height: 844 });
			try {
				await alex.goto(appsUrl(), { waitUntil: "domcontentloaded" });
				await page(alex).waitFor(T);
				await envRow(alex, "staging").locator("[data-environment-toggle]").click();
				await envRow(alex, "staging").locator("[data-environment-apps] [data-app-row='atlas/web']").waitFor(T);
				const overflow = await alex.evaluate(() => {
					const scroller = document.querySelector("[data-view='apps'] [data-scroll]") as HTMLElement;
					return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, list: scroller.scrollWidth - scroller.clientWidth };
				});
				expect(overflow).toEqual({ page: 0, list: 0 });
				await alex.locator("[data-apps-environments]").scrollIntoViewIfNeeded();
				await shot(alex, "environments-phone");
			} finally {
				await alex.setViewportSize({ width: 1440, height: 900 });
			}
		}),
		60_000,
	);

	test(
		"a viewer sees the environments and changes nothing",
		journey("app-environments-viewer", () => [alex], async () => {
			await setRole(e2e, "hannah", "viewer");
			const hannah = await e2e.open("hannah", "/:org/w/:workspace/apps");
			try {
				await page(hannah).waitFor(T);
				await envRow(hannah, "staging").waitFor(T);
				expect(await hannah.locator("[data-new-environment]").count()).toBe(0);
				expect(await envRow(hannah, "staging").locator("[data-environment-action]").count()).toBe(0);
				expect(await envRow(hannah, "staging").getByRole("button", { name: "More for Staging" }).count()).toBe(0);
			} finally {
				await hannah.context().close();
				await setRole(e2e, "hannah", "editor");
			}
		}),
		60_000,
	);

	test(
		"Delete says the data goes, takes the environment's apps down with it, and leaves the workspace's own",
		journey("app-environments-delete", () => [alex], async () => {
			await alex.goto(appsUrl(), { waitUntil: "domcontentloaded" });
			await page(alex).waitFor(T);
			const [env] = await environments();
			await envRow(alex, "staging").getByRole("button", { name: "More for Staging" }).click();
			await alex.locator("[data-environment-command='delete']").click();
			const confirm = alex.getByRole("alertdialog").or(alex.getByRole("dialog")).filter({ hasText: "Delete Staging?" });
			await confirm.waitFor(T);
			expect(await text(confirm)).toContain("their data is removed");
			await shot(alex, "environments-delete");
			await confirm.getByRole("button", { name: "Delete environment" }).click();
			await toast(alex, "Deleted Staging").waitFor(T);
			await envRow(alex, "staging").waitFor({ state: "detached", ...T });
			await alex.locator("[data-apps-no-environments]").waitFor(T);
			expect(await environments()).toEqual([]);
			const resets = hosting.calls.filter((c) => c.method === "app.reset").map((c) => c.params);
			expect(resets.length).toBe(2);
			expect(resets.every((p) => p.keepData === false && p.volumes.every((v: string) => v.includes(env!.id)))).toBe(true);
			expect(hosting.last("app.network.remove")).toEqual({ network: `yard-net-${env!.id.replace(/_/g, "-")}` });
			// The workspace's own apps are as they were.
			await ownApp(alex, "atlas/web").waitFor(T);
			expect(await ownApp(alex, "atlas/web").getAttribute("data-app-state")).toBe("none");
		}),
		60_000,
	);
});

test("the environments journey logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
