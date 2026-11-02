import { afterAll, beforeAll, describe, expect, mock, spyOn, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { loadDevice } from "../apps/runner/src/device.ts";
import { hostExec } from "../apps/runner/src/exec.ts";
import { RunnerVault } from "../apps/runner/src/vault/index.ts";
import { signedEncryptionKey } from "../apps/runner/src/vault/keys.ts";
import { RUNNER_VERSION } from "../apps/runner/src/version.ts";
import { LINK_PROTOCOL_VERSION, LinkMessage } from "../packages/shared/src/protocol/index.ts";
import { type FakeS3, startFakeS3 } from "../packages/shared/src/testing/index.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, setRole, showProjects, toast } from "./helpers.ts";

/**
 * The workspace's Apps page (`<base>/apps`, docs/hosting.md): "Apps under the runner's domain".
 *
 * The page as its screen shows it, empty and then with apps added through "Add app"; a workspace app that starts,
 * shows its address under the chosen domain and stops; a database with no address; the domains a workspace can
 * choose among, one added and verified in the runner's settings, and the public edge's as the domain of another
 * runner ("Proxied by", with the warning); the previews of open projects with their state, and "Who can open them"
 * applied to the next preview started.
 *
 * What is real here: the browser, the API, the workspace's own runner (it packs the app's source from the workspace's
 * copy of the repository). What stands in: the runner that hosts ("preview-01") and the public edge ("edge-01") are
 * connections on the runner link that record what they are asked and answer as a healthy runner would (there is no
 * Docker here), DNS answers from a table in this file, and the bucket an app's source travels through is a local one. Containers, the proxy, certificates and the tunnel are
 * covered by apps/runner/src/apps.test.ts, hosting.test.ts and hosting-edge.test.ts.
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

/** A runner on the link that runs nothing: it records what it is asked and answers as a healthy one would. */
class StandInRunner {
	calls: { method: string; params: any }[] = [];
	connected = false;
	/** Its id, once the API has made the row. */
	id: string | null = null;
	/** Its real vault code: it holds a key only once an admin grants it one, and opens what it is sent with that. */
	vault!: RunnerVault;
	readonly #vaultMethods = new Map<string, (params: any) => Promise<unknown>>();
	private ws!: WebSocket;

	constructor(private readonly hostname: string) {}

	async connect(apiUrl: string, token: string): Promise<void> {
		const dir = mkdtempSync(join(tmpdir(), "yard-e2e-hosting-"));
		const device = await loadDevice(dir, hostExec, { machineId: this.hostname, hostname: this.hostname });
		this.vault = new RunnerVault(dir, () => this.id);
		this.vault.register({ method: (name: string, run: (params: any) => Promise<unknown>) => this.#vaultMethods.set(name, run) } as never);
		const key = await this.vault.encryptionKey();
		const encryptionKey = await signedEncryptionKey(key, device.signMessage!);
		this.ws = new WebSocket(`${apiUrl.replace(/^http/, "ws")}/ws/runner`, { headers: { authorization: `Bearer ${token}` } } as never);
		const send = (message: unknown) => this.ws.send(JSON.stringify(message));
		const capabilities = { os: "linux", arch: "x64", hostname: this.hostname, cpus: 2, memBytes: 2 ** 31, docker: "27.0", gpu: [], display: false, driver: "docker", posixMode: "off", hosting: { docker: true, maxApps: 10 }, vault: true };
		this.ws.addEventListener("open", () => send({ type: "hello", protocol: LINK_PROTOCOL_VERSION, version: RUNNER_VERSION, capabilities, instance: `e2e-${this.hostname}`, device: device.info, encryptionKey }));
		this.ws.addEventListener("message", async (event) => {
			const message = LinkMessage.parse(JSON.parse(String(event.data)));
			if (message.type === "challenge") send({ type: "proof", signature: await device.sign(message.nonce) });
			else if (message.type === "welcome") this.connected = true;
			else if (message.type === "ping") send({ type: "pong", t: message.t });
			else if (message.type === "rpc.req") {
				this.calls.push({ method: message.method, params: message.params });
				try {
					const own = this.#vaultMethods.get(message.method);
					send({ type: "rpc.res", id: message.id, ok: true, result: own ? await own(message.params) : this.answer(message.method, message.params as any) });
				} catch (err) {
					send({ type: "rpc.res", id: message.id, ok: false, error: { code: "refused", message: String((err as Error).message) } });
				}
			}
		});
		await until(`${this.hostname} is connected`, () => this.connected, (on) => on, 10_000);
	}

	private answer(method: string, p: any): unknown {
		const status = (state: string) => ({ instanceId: p.instanceId, state, error: null, sourceSha: p.source?.sha ?? null });
		switch (method) {
			case "hosting.configure":
				return { enabled: p.enabled, docker: true, proxy: p.enabled ? "up" : "off", ports: ["0.0.0.0:443"], certificate: "none", originCertificate: null, fingerprint: null, tunnel: "off", tunnels: null, maxApps: 10, lastError: null };
			case "app.start":
			case "app.restart":
				// The work goes on after the answer: "running" arrives as an event, as from a real runner.
				setTimeout(() => this.ws.send(JSON.stringify({ type: "event", name: "app.status", payload: status("running") })), 300);
				return method === "app.restart" ? { ...status("building"), rebuilt: true } : status("building");
			case "app.stop":
			case "app.reset":
			case "app.network.remove":
				return { ok: true };
			case "app.status":
				return { instances: p.instanceIds.map((id: string) => ({ instanceId: id, state: "running", error: null, sourceSha: null })) };
			case "app.logs":
				return { lines: [{ seq: 1, t: Date.now(), stream: "build", text: "installing" }, { seq: 2, t: Date.now(), stream: "run", text: "listening on 5173" }].filter((line) => line.seq > p.since) };
		}
		throw new Error(`unexpected ${method}`);
	}

	last(method: string): any {
		return this.calls.filter((call) => call.method === method).at(-1)?.params;
	}

	count(method: string): number {
		return this.calls.filter((call) => call.method === method).length;
	}

	close(): void {
		this.ws?.close();
	}
}

type Settings = { runnerId: string | null; hostedOn: { id: string; name: string } | null; domain: string | null; domains: { domain: string; runnerName: string; reach: string; proxiedBy: string | null }[]; previewVisibility: string };
type Instance = { state: string; urls: { url: string; visibility: string; kind: string }[] } | null;
type View = { blocked: string | null; apps: { repo: string; name: string; source: string; spec: Record<string, unknown>; instance: Instance }[]; previews: { containerId: string; slug: string; name: string; instance: NonNullable<Instance> }[] };

const DOMAIN = "apps.northport.example";
const SECOND = "preview.northport.example";
const EDGE = "yrd-apps.example";
const T = { timeout: 20_000 };

let e2e: E2E;
let alex: Page;
let ws = "";
let slug = "";
let hostingId = "";
let grantVault: () => Promise<void> = async () => {};
let s3: FakeS3 | undefined;
const hosting = new StandInRunner("preview-01");
const edge = new StandInRunner("edge-01");

const settings = () => e2e.api<Settings>("alex", `/v1/workspaces/${ws}/apps/settings`);
const view = () => e2e.api<View>("alex", `/v1/workspaces/${ws}/apps/view`);
const appOf = async (name: string) => (await view()).apps.find((app) => app.name === name);
const appsUrl = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace/apps")}`;
const page = (p: Page) => p.locator("[data-view='apps'][data-apps-loaded='true']");
const row = (p: Page, ref: string) => p.locator(`[data-app-row="${ref}"]`);
const inState = (p: Page, ref: string, state: string) => p.locator(`[data-app-row="${ref}"][data-app-state='${state}']`).waitFor(T);
const option = (p: Page, domain: string) => p.locator(`[data-apps-domains] [data-domain-option='${domain}']`);
const text = async (target: ReturnType<Page["locator"]>) => (await target.innerText()).replace(/\s+/g, " ").trim();
const startButton = (p: Page, ref: string) => row(p, ref).locator("[data-app-actions]").getByRole("button", { name: "Start", exact: true });
const stopButton = (p: Page, ref: string) => row(p, ref).locator("[data-app-actions]").getByRole("button", { name: "Stop", exact: true });

async function openApps(p: Page): Promise<void> {
	await p.goto(appsUrl(), { waitUntil: "domcontentloaded" });
	await page(p).waitFor(T);
}

/** Alex becomes the instance's admin with the code the API prints (it runs in this process): only an admin sets up the public edge. */
async function claimAdmin(): Promise<void> {
	const log = spyOn(console, "log").mockImplementation(() => {});
	try {
		await e2e.api("alex", "/v1/admin/claim/request", { json: {} });
		const code = log.mock.calls.map((call) => String(call[0])).find((line) => line.startsWith("admin claim code for"))!.match(/(\d{4}-\d{4})/)![1]!;
		await e2e.api("alex", "/v1/admin/claim", { json: { code } });
	} finally {
		log.mockRestore();
	}
}

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	slug = e2e.seeded.workspace!.slug;
	alex = await e2e.open("alex", "/:org/w/:workspace/apps");
	await page(alex).waitFor(T);
	await showProjects(alex, "sidebar");
}, 120_000);
afterAll(async () => {
	hosting.close();
	edge.close();
	await e2e?.stop();
	s3?.stop();
});

describe("the Apps page", () => {
	test(
		"the page: its header, Add app, Domain and Project previews; empty until an app is added in the dialog, then apps per repository",
		journey("apps-page", () => [alex], async () => {
			// The header, as on the screen: the title, what the page is for, and the one primary button.
			expect(await text(alex.locator("[data-view='apps'] h1"))).toBe("Apps");
			expect(await text(alex.locator("[data-view='apps'] h1 + *"))).toBe("Run what a repository contains on your runner. Every app gets a name under the runner's domain, so there is no DNS to set up per app.");
			expect(await text(alex.locator("[data-add-app]"))).toBe("Add app");
			// Nothing yet: no apps, no runner that hosts, so no domain and no previews. Each part says so.
			expect(await alex.locator("[data-view='apps']").getAttribute("data-apps-count")).toBe("0");
			expect(await text(alex.locator("[data-apps-empty]"))).toContain("No apps yet");
			await alex.locator("[data-apps-empty]").getByRole("button", { name: "Set up with the agent" }).waitFor();
			expect(await text(alex.locator("[data-apps-blocked]"))).toContain("Turn on hosting on one of your runners");
			expect(await text(alex.locator("[data-apps-domains] h2"))).toBe("Domain");
			expect(await text(alex.locator("[data-apps-domains]"))).toContain("Addresses are {app}-{workspace}.{domain}");
			expect(await text(alex.locator("[data-apps-no-domain]"))).toContain("No runner hosts this workspace's apps yet");
			expect(await text(alex.locator("[data-open-runner-settings]"))).toBe("Open runner settings");
			expect(await text(alex.locator("[data-apps-previews] h2"))).toBe("Project previews");
			expect(await alex.locator("[data-apps-previews]").getAttribute("data-apps-previews")).toBe("0");
			expect(await text(alex.locator("[data-apps-previews]"))).toContain("Who can open them");
			expect(await alex.locator("[data-preview-visibility]").getAttribute("data-preview-visibility")).toBe("team");
			await alex.locator("[data-apps-no-previews]").waitFor();

			// "Add app": the form over the JSON. A web app from a folder of the repository.
			await alex.locator("[data-add-app] button").click();
			const dialog = alex.locator("[data-dialog='app-config']");
			await dialog.locator("[data-app-form][data-app-kind='service']").waitFor(T);
			// The workspace has one repository, so there is none to choose: the dialog names it.
			expect(await text(dialog)).toContain("New app atlas Workspace");
			await dialog.getByLabel("Name", { exact: true }).fill("web");
			await dialog.getByLabel("Port", { exact: true }).fill("5173");
			await dialog.getByLabel("Folder in the repository").fill("apps/web");
			await dialog.getByLabel("Start command").fill("bun run dev");
			await dialog.getByRole("button", { name: "Save", exact: true }).click();
			await dialog.waitFor({ state: "detached", ...T });
			await row(alex, "atlas/web").waitFor(T);
			// And a database: its kind is chosen in the form.
			await alex.locator("[data-add-app] button").click();
			await dialog.locator("[data-app-form]").waitFor(T);
			await dialog.getByLabel("Name", { exact: true }).fill("db");
			await dialog.getByRole("combobox", { name: "Kind" }).click();
			await alex.getByRole("option", { name: "Database" }).click();
			await dialog.locator("[data-app-form][data-app-kind='database']").waitFor(T);
			await dialog.getByRole("button", { name: "Save", exact: true }).click();
			await dialog.waitFor({ state: "detached", ...T });
			await row(alex, "atlas/db").waitFor(T);

			// Apps per repository: the repository by its full name, each app one line with what it is and where it runs from.
			const repo = alex.locator("[data-apps-repo='atlas']");
			expect(await text(repo.locator("h2"))).toBe("northport/atlas");
			expect(await repo.locator("[data-app-row][data-app-layout='line']").count()).toBe(2);
			expect(await alex.locator("[data-view='apps']").getAttribute("data-apps-count")).toBe("2");
			expect(await alex.locator("[data-apps-empty]").count()).toBe(0);
			const web = await text(row(alex, "atlas/web"));
			expect(web).toContain("Service, port 5173");
			expect(web).toContain("apps/web: bun run dev");
			expect(await row(alex, "atlas/web").getAttribute("data-app-state")).toBe("none");
			expect(await text(row(alex, "atlas/db"))).toMatch(/Database, Postgres \d+/);
			// A database never has an address, running or not.
			expect(await text(row(alex, "atlas/db").locator("[data-app-address]"))).toBe("Internal only, no address");
			// Without a runner that hosts, nothing can start.
			expect(await startButton(alex, "atlas/web").isDisabled()).toBe(true);
			// What the dialog saved, through the API: two apps of the workspace.
			const saved = (await view()).apps;
			expect(saved.map((app) => [app.repo, app.name, app.source, app.spec.kind])).toEqual([
				["atlas", "db", "workspace", "database"],
				["atlas", "web", "workspace", "service"],
			]);
			expect(saved.find((app) => app.name === "web")!.spec).toMatchObject({ workdir: "apps/web", start: "bun run dev", ports: [{ port: 5173 }] });
			// With apps there is the environment they start with.
			await alex.locator("[data-apps-env]").waitFor(T);
			// A repository's menu: add an app there, save as the org default, set up with the agent.
			await repo.getByRole("button", { name: "More for atlas" }).click();
			for (const command of ["add", "default", "agent"]) await alex.locator(`[data-repo-command='${command}']`).waitFor();
			await alex.keyboard.press("Escape");

			// A viewer reads the page and changes nothing on it.
			await setRole(e2e, "hannah", "viewer");
			const hannah = await e2e.open("hannah", "/:org/w/:workspace/apps");
			try {
				await page(hannah).waitFor(T);
				await row(hannah, "atlas/web").waitFor(T);
				expect(await hannah.locator("[data-add-app]").count()).toBe(0);
				expect(await hannah.locator("[data-app-actions]").count()).toBe(0);
				expect(await hannah.locator("[data-preview-visibility] [role='combobox']").isDisabled()).toBe(true);
			} finally {
				await hannah.context().close();
				await setRole(e2e, "hannah", "editor");
			}
		}),
		120_000,
	);

	test(
		"a workspace app starts, shows its address under the runner's domain and stops; a database runs with no address",
		journey("apps-page-run", () => [alex], async () => {
			// The apps will run on another runner than the workspace's, so an app's source travels through the organization's bucket.
			s3 = startFakeS3("northport-files");
			await e2e.api("alex", "/v1/orgs/:org/storage", { method: "PUT", json: { kind: "r2", endpoint: s3.url, bucket: s3.bucket, accessKeyId: "key", secretAccessKey: "secret" } });
			// Another runner of the organization hosts: hosting on, its domain verified by its TXT record.
			const created = await e2e.api<{ runner: { id: string }; token: string }>("alex", "/v1/orgs/:org/runners", { json: { name: "preview-01" } });
			hostingId = created.runner.id;
			// As an org admin does on the Runners page for a second runner: what it runs may have secrets.
			grantVault = async () => {
				await e2e.api("alex", `/v1/orgs/${e2e.seeded.org!.id}/vault/grants/${hostingId}`, { method: "POST", json: {} });
				await until("the runner holds the vault", () => hosting.vault.vaultIds.length, (n) => n > 0, 15_000);
			};
			const base = `/v1/orgs/:org/runners/${hostingId}/hosting`;
			const set = await e2e.api<{ domain: { status: string; records: { type: string; name: string; value: string | null }[] } }>("alex", base, { method: "PUT", json: { enabled: true, domain: DOMAIN, acceptsWorkspaces: false } });
			expect(set.domain.status).toBe("pending");
			txt.set(`_yard-verify.${DOMAIN}`, set.domain.records.find((record) => record.type === "TXT")!.value!);
			expect((await e2e.api<{ domain: { status: string } }>("alex", `${base}/verify`, { json: {} })).domain.status).toBe("verified");
			hosting.id = hostingId;
			await hosting.connect(e2e.apiUrl, created.token);
			await grantVault();

			await openApps(alex);
			// It is the runner the apps run on, chosen for the workspace; its domain is the one in use.
			await alex.locator("[data-apps-blocked]").waitFor({ state: "detached", ...T });
			expect(await text(alex.locator("[data-apps-runner-select] [role='combobox']"))).toContain("preview-01, chosen for you");
			await option(alex, DOMAIN).waitFor(T);
			expect(await option(alex, DOMAIN).getAttribute("data-selected")).toBe("true");
			const line = await text(option(alex, DOMAIN));
			expect(line).toContain(`*.${DOMAIN}`);
			expect(line).toContain("Set up on preview-01");
			expect(line).toContain("Reached at the runner directly");
			expect(line).toContain("Direct");
			expect(await alex.locator("[data-apps-domains]").getAttribute("data-apps-domain")).toBe(DOMAIN);
			expect(await alex.locator("[data-apps-proxied]").count()).toBe(0);
			expect(await settings()).toMatchObject({ runnerId: null, hostedOn: { id: hostingId, name: "preview-01" }, domain: DOMAIN });

			// Start: the workspace's runner packs its copy of the repository, the hosting runner is asked for the app under <app>-<workspace>.<domain>.
			const host = `web-${slug}.${DOMAIN}`;
			expect(await text(row(alex, "atlas/web").locator("[data-app-address]"))).toBe("Gets its address when it starts");
			await startButton(alex, "atlas/web").click();
			await inState(alex, "atlas/web", "running");
			const request = hosting.last("app.start");
			expect(request.hosts).toEqual([{ port: "web", host, visibility: "team", edge: false }]);
			expect(request.app).toMatchObject({ containerId: ws, repo: "atlas", name: "web" });
			// The source is the workspace's own copy, on its base branch.
			const tarball = Bun.gunzipSync(new Uint8Array(await (await fetch(request.source.url)).arrayBuffer()));
			expect(new TextDecoder().decode(tarball)).toContain("export function AssetGrid()");
			const address = row(alex, "atlas/web").locator("[data-app-address]");
			expect(await address.getAttribute("data-app-address")).toBe(host);
			expect(await text(address)).toBe(host);
			// A team app opens through Yard, which signs the visitor in to its host first.
			expect(await address.locator("a").getAttribute("href")).toBe(`/open-app?url=${encodeURIComponent(`https://${host}`)}`);
			expect(await text(row(alex, "atlas/web"))).toContain("Running");
			expect((await appOf("web"))!.instance).toMatchObject({ state: "running", urls: [{ url: `https://${host}`, visibility: "team", kind: "domain" }] });
			// The tab keeps the page's name while it runs; the row says what runs.
			await inState(alex, "atlas/web", "running");

			// Its logs, from the row's menu.
			await row(alex, "atlas/web").locator("[data-app-more] button").click();
			await alex.locator("[data-app-command='logs']").click();
			await alex.locator("[data-dialog='app-logs']", { hasText: "listening on 5173" }).waitFor(T);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='app-logs']").waitFor({ state: "detached", ...T });

			// The database runs too, and still has no address: nothing of it is served.
			await startButton(alex, "atlas/db").click();
			await inState(alex, "atlas/db", "running");
			expect(await text(row(alex, "atlas/db").locator("[data-app-address]"))).toBe("Internal only, no address");
			expect(await row(alex, "atlas/db").locator("[data-app-address] a").count()).toBe(0);
			expect(hosting.last("app.start").app.name).toBe("db");
			expect(hosting.last("app.start").hosts).toEqual([]);
			expect((await appOf("db"))!.instance).toMatchObject({ state: "running", urls: [] });

			// Stop: the runner is told, the row says so, and the address is no link any more.
			await stopButton(alex, "atlas/web").click();
			await inState(alex, "atlas/web", "stopped");
			expect(hosting.last("app.stop")).toMatchObject({ instanceId: request.instanceId });
			expect(await row(alex, "atlas/web").locator("[data-app-address] a").count()).toBe(0);
			expect((await appOf("web"))!.instance!.state).toBe("stopped");
			await startButton(alex, "atlas/web").waitFor(T);
		}),
		120_000,
	);

	test(
		"a workspace chooses among the domains it can use: one added in the runner's settings, and the public edge's, which is proxied and says so",
		journey("apps-page-domains", () => [alex], async () => {
			// "Open runner settings": the hosting runner's settings open over the page. Another domain is added there.
			await alex.locator("[data-open-runner-settings] button").click();
			await alex.waitForURL((url) => url.searchParams.get("runner") === hostingId && url.searchParams.get("runner-tab") === "hosting", T);
			// Its setup token was never exchanged: the settings open on the setup steps first, then on its Hosting tab.
			const setup = alex.locator("[role='dialog']:has([data-runner-setup]) button:has-text('Settings')");
			await setup.or(alex.locator("[data-runner-settings-tab='hosting']")).first().waitFor(T);
			if (await setup.isVisible()) {
				await setup.click();
				await alex.locator("#runner-settings-tab-hosting").click();
			}
			const section = alex.locator("[data-runner-hosting-settings]");
			await section.waitFor(T);
			expect(await section.locator("[data-hosting-more-domains]").getAttribute("data-hosting-more-domains")).toBe("0");
			await section.locator("[data-add-domain] button").click();
			await section.locator("[data-add-domain-form] input").fill(SECOND);
			await section.locator("[data-add-domain-form]").getByRole("button", { name: "Add", exact: true }).click();
			const added = section.locator(`[data-hosting-domain-row='${SECOND}']`);
			await added.waitFor(T);
			await added.locator("[data-dns-record='TXT']", { hasText: `_yard-verify.${SECOND}` }).waitFor(T);
			// Pending, it is not on offer to the workspace.
			expect((await settings()).domains.map((d) => d.domain)).toEqual([DOMAIN]);
			// Its record is created, and Verify sees it.
			txt.set(`_yard-verify.${SECOND}`, (await added.locator("[data-dns-record='TXT'] code").innerText()).trim());
			await added.getByRole("button", { name: "Verify" }).click();
			await added.getByRole("button", { name: "Verify" }).waitFor({ state: "detached", ...T });
			await until("both domains verified", async () => (await e2e.api<{ domains: { domain: string; status: string }[] }>("alex", `/v1/orgs/:org/runners/${hostingId}/hosting`)).domains.map((d) => `${d.domain} ${d.status}`), (all) => all.join() === `${DOMAIN} verified,${SECOND} verified`, 15_000);
			// The runner is told both, the default first.
			await until("the runner configured with both", () => hosting.last("hosting.configure")?.domains ?? [], (domains) => domains.length === 2, 10_000);
			expect(hosting.last("hosting.configure")).toMatchObject({ domain: DOMAIN, domains: [DOMAIN, SECOND] });

			// Back on the page: two domains of the same runner, both direct, the default still chosen.
			await openApps(alex);
			await option(alex, SECOND).waitFor(T);
			expect(await alex.locator("[data-apps-domains] [data-domain-option]").evaluateAll((rows) => rows.map((el) => `${el.getAttribute("data-domain-option")} ${el.getAttribute("data-selected")}`))).toEqual([`${DOMAIN} true`, `${SECOND} false`]);
			expect(await text(option(alex, SECOND))).toContain("Direct");
			// Choosing the other one: saved for the workspace, and what runs is told to restart for it.
			await option(alex, SECOND).click();
			await alex.locator(`[data-apps-domains][data-apps-domain='${SECOND}']`).waitFor(T);
			expect(await option(alex, SECOND).getAttribute("aria-checked")).toBe("true");
			expect(await option(alex, DOMAIN).getAttribute("data-selected")).toBe("false");
			await toast(alex, "Running apps move to the new domain when they restart").waitFor(T);
			expect((await settings()).domain).toBe(SECOND);
			expect(await alex.locator("[data-apps-proxied]").count()).toBe(0);
			// The app's address is under the chosen domain from its next start.
			await startButton(alex, "atlas/web").click();
			await alex.locator(`[data-app-row="atlas/web"][data-app-state='running'] [data-app-address='web-${slug}.${SECOND}']`).waitFor(T);
			expect(hosting.last("app.start").hosts).toEqual([{ port: "web", host: `web-${slug}.${SECOND}`, visibility: "team", edge: false }]);
			await stopButton(alex, "atlas/web").click();
			await inState(alex, "atlas/web", "stopped");

			// A domain of another runner: the instance's public edge gives out names under its own domain, and the hosting
			// runner takes them ("Free subdomain", through a tunnel).
			await claimAdmin();
			const official = await e2e.api<{ runner: { id: string }; token: string }>("alex", "/v1/admin/runners", { json: { name: "edge-01" } });
			await e2e.api("alex", `/v1/admin/runners/${official.runner.id}/hosting/edge`, { method: "PUT", json: { edge: true } });
			await e2e.api("alex", `/v1/admin/runners/${official.runner.id}/hosting`, { method: "PUT", json: { enabled: true, domain: EDGE, tls: "off", acceptsWorkspaces: false } });
			await e2e.api("alex", `/v1/admin/runners/${official.runner.id}/hosting/domain/vouch`, { json: {} });
			await edge.connect(e2e.apiUrl, official.token);
			await e2e.api("alex", `/v1/orgs/:org/runners/${hostingId}/hosting`, { method: "PUT", json: { enabled: true, domain: DOMAIN, acceptsWorkspaces: false, publicSubdomains: true, publicMode: "tunnel" } });
			expect((await settings()).domains).toEqual([
				{ domain: DOMAIN, runnerId: hostingId, runnerName: "preview-01", reach: "direct", proxiedBy: null },
				{ domain: SECOND, runnerId: hostingId, runnerName: "preview-01", reach: "direct", proxiedBy: null },
				{ domain: EDGE, runnerId: official.runner.id, runnerName: "edge-01", reach: "tunnel", proxiedBy: "edge-01" },
			] as never);

			await openApps(alex);
			await option(alex, EDGE).waitFor(T);
			// The row says whose it is, how it is reached, and that it is proxied; the warning is for the domain in use only.
			const line = await text(option(alex, EDGE));
			expect(line).toContain(`*.${EDGE}`);
			expect(line).toContain("Set up on edge-01");
			expect(line).toContain("Reached through a Yard tunnel");
			expect(line).toContain("Proxied by edge-01");
			expect(await option(alex, EDGE).getAttribute("data-selected")).toBe("false");
			expect(await alex.locator("[data-apps-proxied]").count()).toBe(0);
			await option(alex, EDGE).click();
			await alex.locator(`[data-apps-domains][data-apps-domain='${EDGE}']`).waitFor(T);
			const warning = alex.locator("[data-apps-proxied='edge-01']");
			await warning.waitFor(T);
			expect(await text(warning)).toBe(`*.${EDGE} belongs to edge-01 and this workspace runs on preview-01, so edge-01 passes every request on. That extra hop can make the apps slower.`);
			expect((await settings()).domain).toBe(EDGE);
			// Kept: the choice and its warning are there after a reload.
			await openApps(alex);
			await alex.locator("[data-apps-proxied='edge-01']").waitFor(T);
			expect(await option(alex, EDGE).getAttribute("data-selected")).toBe("true");
			// An app started now gets a name under the edge's domain, and the runner is asked to serve it for the edge.
			await startButton(alex, "atlas/web").click();
			await inState(alex, "atlas/web", "running");
			const shown = (await row(alex, "atlas/web").locator("[data-app-address]").getAttribute("data-app-address"))!;
			expect(shown.endsWith(`.${EDGE}`)).toBe(true);
			expect(hosting.last("app.start").hosts).toEqual([{ port: "web", host: shown, visibility: "team", edge: true }]);
			expect((await appOf("web"))!.instance!.urls.map((u) => u.kind)).toEqual(["edge"]);
			await stopButton(alex, "atlas/web").click();
			await inState(alex, "atlas/web", "stopped");

			// Back to the runner's own domain: direct again, and the warning goes.
			await option(alex, DOMAIN).click();
			await alex.locator(`[data-apps-domains][data-apps-domain='${DOMAIN}']`).waitFor(T);
			await alex.locator("[data-apps-proxied]").waitFor({ state: "detached", ...T });
			expect((await settings()).domain).toBe(DOMAIN);
		}),
		180_000,
	);

	test(
		"project previews are listed with their state, and Who can open them applies to the next preview started",
		journey("apps-page-previews", () => [alex], async () => {
			const project = e2e.seeded.container!;
			const title = (await e2e.api<{ title: string }>("alex", `/v1/containers/${project.id}`)).title;
			const previews = alex.locator("[data-apps-previews]");
			const preview = previews.locator(`[data-app-row^="${project.slug}/"]`);
			const start = () => e2e.api("alex", `/v1/containers/${project.id}/apps/atlas/web/start`, { json: {} });
			const stop = () => e2e.api("alex", `/v1/containers/${project.id}/apps/atlas/web/stop`, { json: {} });
			await openApps(alex);
			await alex.locator("[data-apps-no-previews]").waitFor(T);
			expect(await text(previews)).toContain("Applies to previews started from now on.");

			// A project starts a preview from its own branch (its Apps view does this): the page lists it without a reload.
			await start();
			await preview.waitFor(T);
			await previews.locator(`[data-app-row^="${project.slug}/"][data-app-state='running']`).waitFor(T);
			expect(await previews.getAttribute("data-apps-previews")).toBe("1");
			expect(await alex.locator("[data-apps-no-previews]").count()).toBe(0);
			const line = await text(preview);
			expect(line).toContain(title);
			expect(line).toContain("Its branch, web only");
			expect(line).toContain("Running");
			// Its address is the project's own, and it is for the team: opened through Yard's sign-in.
			const host = `web-${project.slug}-atlas.${DOMAIN}`;
			expect(await preview.locator("[data-app-address]").getAttribute("data-app-address")).toBe(host);
			expect(await preview.locator("[data-app-address] a").getAttribute("href")).toBe(`/open-app?url=${encodeURIComponent(`https://${host}`)}`);
			expect(hosting.last("app.start").hosts).toEqual([{ port: "web", host, visibility: "team", edge: false }]);
			// The row leads to the project's Apps view; a preview has no buttons here.
			expect(await preview.getByRole("link", { name: title }).getAttribute("href")).toBe(`${e2e.path("/:org/w/:workspace")}/c/${project.slug}?tab=apps`);
			expect(await preview.locator("[data-app-actions]").count()).toBe(0);
			// A preview is not one of the workspace's own apps.
			expect(await alex.locator("[data-apps-repo] [data-app-row]").count()).toBe(2);

			// "Who can open them": anyone with the link. Saved for the workspace; the running preview stays as it was started.
			await alex.locator("[data-preview-visibility] [role='combobox']").click();
			await alex.getByRole("option", { name: "Anyone with the link" }).click();
			await alex.locator("[data-preview-visibility='public']").waitFor(T);
			expect((await settings()).previewVisibility).toBe("public");
			expect((await view()).previews.map((p) => p.instance.urls[0]!.visibility)).toEqual(["team"]);

			// Stopped, it leaves the list.
			await stop();
			await alex.locator("[data-apps-no-previews]").waitFor(T);
			expect(await previews.getAttribute("data-apps-previews")).toBe("0");

			// The next one started is open to anyone with the link: its address is a plain link.
			await start();
			await previews.locator(`[data-app-row^="${project.slug}/"][data-app-state='running']`).waitFor(T);
			expect(hosting.last("app.start").hosts).toEqual([{ port: "web", host, visibility: "public", edge: false }]);
			expect(await preview.locator("[data-app-address] a").getAttribute("href")).toBe(`https://${host}`);
			expect((await view()).previews).toMatchObject([{ containerId: project.id, slug: project.slug, name: "web", instance: { state: "running", urls: [{ url: `https://${host}`, visibility: "public" }] } }]);
			// The choice is kept after a reload.
			await openApps(alex);
			await alex.locator("[data-preview-visibility='public']").waitFor(T);
			await previews.locator(`[data-app-row^="${project.slug}/"][data-app-state='running']`).waitFor(T);
			// The workspace's own app keeps what its config says: started now, it is still for the team.
			await startButton(alex, "atlas/web").click();
			await inState(alex, "atlas/web", "running");
			expect(await row(alex, "atlas/web").locator("[data-app-address] a").getAttribute("href")).toContain("/open-app?url=");
			await stop();
			await alex.locator("[data-apps-no-previews]").waitFor(T);
		}),
		120_000,
	);

	test(
		"an app's settings list everything it runs with; what is missing shows on its row, a value set there is the app's own at its next start, and a secret never reaches a runner that cannot open it",
		journey("apps-page", () => [alex], async () => {
			// The web app points at an API that is not set up: a link to an app that is not there.
			const web = (await appOf("web"))!;
			await e2e.api("alex", `/v1/workspaces/${ws}/apps/atlas/web`, { method: "PUT", json: { spec: { ...web.spec, env: { PUBLIC_API_URL: "{{app.api.url}}/api/v1" } } } });
			await openApps(alex);
			const count = row(alex, "atlas/web").locator("button[data-app-env-issues]");
			await count.waitFor(T);
			expect(await text(count)).toBe("1 needs a value");
			expect(await row(alex, "atlas/db").locator("[data-app-env-issues]").count()).toBe(0);

			// From the count, straight to the app's Environment: what needs attention first, each value with where it comes from.
			await count.click();
			const dialog = alex.locator("[data-dialog='app-config']");
			const env = dialog.locator("[data-app-config-env] [data-app-env]");
			await env.locator("[data-app-env-var='PUBLIC_API_URL'][data-app-env-status='broken-link']").waitFor(T);
			expect(await env.getAttribute("data-app-env-issues")).toBe("1");
			expect(await text(env.locator("[data-app-env-group='attention']"))).toContain("{{app.api.url}}: no app named api");
			expect(await text(env.locator("[data-app-env-var='PORT']"))).toContain("Set by Yard");
			expect(await text(env.locator("[data-app-env-var='YARD_APP_DB_HOST']"))).toContain("db-atlas");

			// A secret of this app's own: typed once, hidden from then on.
			await env.getByRole("button", { name: "Variable" }).click();
			const draft = env.locator("[data-app-env-draft]");
			await draft.getByLabel("Name", { exact: true }).fill("STRIPE_SECRET_KEY");
			await draft.getByRole("checkbox", { name: "Secret" }).click();
			await draft.getByLabel("Value (hidden once saved)").fill("sk_test_e2e_only");
			await draft.getByRole("button", { name: "Save value" }).click();
			const stripe = env.locator("[data-app-env-var='STRIPE_SECRET_KEY'][data-app-env-status='ok']");
			await stripe.waitFor(T);
			expect(await text(stripe)).toContain("Hidden");
			expect(await text(stripe)).toContain("Workspace, this app");
			expect(await alex.content()).not.toContain("sk_test_e2e_only");

			// The broken link, changed where it is listed: saved as the app's own value, the config left alone.
			await env.getByRole("button", { name: "Change PUBLIC_API_URL" }).click();
			await draft.getByLabel("Value", { exact: true }).fill("https://api.example.test/api/v1");
			await draft.getByRole("button", { name: "Save value" }).click();
			await env.locator("[data-app-env-var='PUBLIC_API_URL'][data-app-env-status='ok']").waitFor(T);
			expect(await env.getAttribute("data-app-env-issues")).toBe("0");
			expect(await text(env.locator("[data-app-env-group='own']"))).toContain("https://api.example.test/api/v1");
			await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
			await dialog.waitFor({ state: "detached", ...T });
			await row(alex, "atlas/web").locator("[data-app-env-issues]").waitFor({ state: "detached", ...T });
			expect(((await appOf("web"))!.spec.env as Record<string, string>).PUBLIC_API_URL).toBe("{{app.api.url}}/api/v1");

			// The page's Environment lists the same two values under the app, with a way back to everything it gets.
			const group = alex.locator("[data-apps-env] [data-env-group='atlas/web']");
			await group.locator("[data-env-row='STRIPE_SECRET_KEY']").waitFor(T);
			await group.locator("[data-env-row='PUBLIC_API_URL']").waitFor(T);
			await group.getByRole("button", { name: "Everything web gets" }).click();
			await env.locator("[data-app-env-var='STRIPE_SECRET_KEY']").waitFor(T);
			await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
			await dialog.waitFor({ state: "detached", ...T });

			// A runner that holds no vault gets nothing at all: the start is refused with the reason, and no value leaves in the clear.
			const starts = () => hosting.calls.filter((call) => call.method === "app.start" || call.method === "app.restart");
			await e2e.api("alex", `/v1/orgs/${e2e.seeded.org!.id}/vault/grants/${hostingId}`, { method: "DELETE" });
			await until("the runner has forgotten the vault", () => hosting.vault.vaultIds.length, (n) => n === 0, 15_000);
			const before = starts().length;
			const refused = await e2e.api("alex", `/v1/workspaces/${ws}/apps/atlas/web/restart`, { method: "POST", json: {} }).then(() => "", (err: Error) => err.message);
			expect(refused).toContain("vault_missing");
			expect(starts().length).toBe(before);
			expect(JSON.stringify(hosting.calls)).not.toContain("sk_test_e2e_only");

			// An admin grants it the vault. At the next start the app runs with them, the secret sealed for this runner and marked as one for its logs.
			await grantVault();
			await e2e.api("alex", `/v1/workspaces/${ws}/apps/atlas/web/restart`, { method: "POST", json: {} });
			await inState(alex, "atlas/web", "running");
			const started = starts().at(-1)!.params;
			expect(started.env.PUBLIC_API_URL).toBe("https://api.example.test/api/v1");
			expect(started.secretNames).toContain("STRIPE_SECRET_KEY");
			expect(started.notices).toEqual([]);
			expect(JSON.stringify(started)).not.toContain("sk_test_e2e_only");
			expect(Object.values(await hosting.vault.openAll(started.sealed))).toContain("sk_test_e2e_only");
		}),
		120_000,
	);
});

test("the Apps page logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
