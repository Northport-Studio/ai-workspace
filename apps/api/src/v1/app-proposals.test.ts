/**
 * Apps the agent proposes as chat cards: nothing is saved until a person confirms one, the config lands in the layer
 * they chose (the workspace, or a project with a checkout of the repository), the message records it for everyone,
 * and only editors of the chat's own workspace may do it. The workspace box's `yard app config show` lists what exists.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AppConfig, ChatMessage } from "@yard/shared/contract";
import { BoxCliOp, type RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { appConfig, appEnv, chat, chatMessage, container, containerRepo, repo, runner, workspace, workspaceMember, workspaceRepo } from "../db/schema/index.ts";
import { BoxCli } from "../lib/box-cli.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let vic: TestUser;
let eve: TestUser;
let wsId: string;
let ctrId: string;
let chatId: string;
let messageId: string;
let runnerId: string;

const web = { kind: "service", start: "bun run dev", ports: [{ port: 5173 }], dependsOn: ["db"] };
const db = { kind: "database", engine: "postgres", version: "16" };
const api = { kind: "service", start: "bun run start", ports: [{ port: 3000 }], env: { APP_URL: "{{app.web.url}}", SECRET_ENCRYPTION_ACTIVE_KEY_ID: "k1" } };
const apiSecrets = [{ name: "SECRET_ENCRYPTION_KEYS", generate: { bytes: 32, encoding: "base64", prefix: "k1:" }, why: "keyId:base64(32 bytes)" }, { name: "STRIPE_SECRET_KEY" }, { name: "SESSION_SECRET", generate: { bytes: 24, encoding: "hex" } }];
const confirmPath = (index: number) => `/v1/chats/${chatId}/messages/${messageId}/apps/${index}`;
const message = async () => ((await (await alex.get(`/v1/chats/${chatId}`)).json()) as { messages: ChatMessage[] }).messages.find((m) => m.id === messageId)!;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "vic@northport.dev", role: "member" })).json()) as { url: string };
	vic = await t.signUp("vic@northport.dev", "Vic");
	await vic.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	eve = await t.signUp("eve@elsewhere.dev", "Eve");
	await eve.post("/v1/orgs", { name: "Elsewhere" });

	const d = t.deps.db;
	const [r] = await d.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.19.0", capabilities: {} as RunnerCapabilities }).returning();
	runnerId = r!.id;
	const [ws] = await d.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	await d.insert(workspaceMember).values({ workspaceId: wsId, userId: vic.id, role: "viewer" });
	const [rp] = await d.insert(repo).values({ orgId, slug: "shop", fullName: "northport/shop", cloneUrl: "https://github.com/northport/shop.git" }).returning();
	await d.insert(workspaceRepo).values({ workspaceId: wsId, repoId: rp!.id, status: "ready" });
	const [ctr] = await d.insert(container).values({ workspaceId: wsId, slug: "checkout", title: "Checkout", instructions: "x", status: "ready", createdBy: alex.id }).returning();
	ctrId = ctr!.id;
	await d.insert(containerRepo).values({ containerId: ctrId, repoId: rp!.id, mode: "worktree", branch: "ctr/checkout", base: "origin/main" });
	// The workspace chat, with an agent reply proposing two apps and something else.
	const [ch] = await d.insert(chat).values({ workspaceId: wsId, containerId: null, userId: alex.id }).returning();
	chatId = ch!.id;
	const actions = [
		{ kind: "app", repo: "shop", name: "web", spec: web, why: "package.json has vite dev", project: "checkout" },
		{ kind: "app", repo: "shop", name: "db", spec: db },
		{ kind: "feedback", title: "t", summary: "s" },
		{ kind: "app", repo: "shop", name: "api", spec: api, secrets: apiSecrets },
	];
	const text = `Two apps.\n\n\`\`\`json chat-actions\n${JSON.stringify(actions)}\n\`\`\``;
	const { parseChatActions } = await import("@yard/shared/chat");
	const [msg] = await d.insert(chatMessage).values({ chatId, seq: 1, role: "agent", text, meta: { actions: parseChatActions(text) } }).returning();
	messageId = msg!.id;
});
afterAll(() => t.close());

describe("app proposals", () => {
	test("nothing is saved before a person confirms", async () => {
		expect(await t.deps.db.select().from(appConfig)).toHaveLength(0);
		expect((await message()).appsSaved).toEqual([]);
	});

	test("a viewer is refused, another organization does not see the chat", async () => {
		const bodyOf = { layer: "workspace", name: "web", spec: web };
		expect((await vic.post(confirmPath(0), bodyOf)).status).toBe(403);
		expect((await vic.post(`${confirmPath(0)}/skip`)).status).toBe(403);
		const outside = await eve.post(confirmPath(0), bodyOf);
		expect(outside.status).toBe(404);
		expect(((await outside.json()) as { code: string }).code).toBe("chat_not_found");
		expect(await t.deps.db.select().from(appConfig)).toHaveLength(0);
	});

	test("an index that is not an app proposal is not found", async () => {
		for (const index of [2, 7]) {
			const res = await alex.post(confirmPath(index), { layer: "workspace", name: "web", spec: web });
			expect(res.status).toBe(404);
			expect(((await res.json()) as { code: string }).code).toBe("action_not_found");
		}
	});

	test("confirming saves the edited spec to the workspace layer and records it on the message", async () => {
		const edited = { ...web, ports: [{ port: 3000, visibility: "public" }] };
		const res = await alex.post(confirmPath(0), { layer: "workspace", name: "storefront", spec: edited });
		expect(res.status).toBe(200);
		const saved = (await res.json()) as AppConfig;
		expect(saved).toMatchObject({ layer: "workspace", repo: "shop", name: "storefront" });
		expect(saved.spec.ports[0]).toMatchObject({ port: 3000, visibility: "public" });
		const listed = (await (await alex.get(`/v1/workspaces/${wsId}/apps`)).json()) as { configs: AppConfig[] };
		expect(listed.configs.map((c) => c.name)).toEqual(["storefront"]);
		expect((await message()).appsSaved).toEqual([{ index: 0, layer: "workspace", containerId: null, name: "storefront", savedBy: alex.id, at: expect.any(String) }]);
	});

	test("confirming to a project saves in its layer; an invalid spec saves nothing", async () => {
		const bad = await alex.post(confirmPath(1), { layer: "project", projectId: ctrId, name: "db", spec: { kind: "database" } });
		expect(bad.status).toBe(400);
		const res = await alex.post(confirmPath(1), { layer: "project", projectId: ctrId, name: "db", spec: db });
		expect(res.status).toBe(200);
		expect(((await res.json()) as AppConfig).layer).toBe("project");
		const [row] = await t.deps.db.select().from(appConfig).where(eq(appConfig.name, "db"));
		expect(row).toMatchObject({ scope: "container", containerId: ctrId });
		expect((await message()).appsSaved.map((s) => [s.index, s.layer, s.containerId])).toEqual([
			[0, "workspace", null],
			[1, "project", ctrId],
		]);
		const missing = await alex.post(confirmPath(1), { layer: "project", projectId: "ctr_elsewhere", name: "db", spec: db });
		expect(missing.status).toBe(404);
	});

	test("the project counts the apps only it has, until they are promoted", async () => {
		const count = async () => ((await (await alex.get(`/v1/containers/${ctrId}`)).json()) as { projectApps: number }).projectApps;
		expect(await count()).toBe(1);
		expect((await alex.post(`/v1/containers/${ctrId}/apps/config/shop/db/promote`)).status).toBe(200);
		expect(await count()).toBe(0);
		const listed = (await (await alex.get(`/v1/workspaces/${wsId}/apps`)).json()) as { configs: AppConfig[] };
		expect(listed.configs.map((c) => c.name).sort()).toEqual(["db", "storefront"]);
		// Back in the project for the tests below.
		await t.deps.db.update(appConfig).set({ scope: "container", containerId: ctrId }).where(eq(appConfig.name, "db"));
	});

	test("skipping records the index", async () => {
		const res = await alex.post(`${confirmPath(1)}/skip`);
		expect(res.status).toBe(200);
		expect(((await res.json()) as ChatMessage).appsSkipped).toEqual([1]);
		expect((await message()).appsSkipped).toEqual([1]);
	});

	test("confirming creates the proposal's secrets as env of that app: generated ones sealed, the others without a value, none ever returned", async () => {
		const d = t.deps.db;
		// The person switched SESSION_SECRET to "I'll paste my own" on the card.
		const edited = apiSecrets.map((s) => (s.name === "SESSION_SECRET" ? { name: s.name } : s));
		const res = await alex.post(confirmPath(3), { layer: "workspace", name: "api", spec: api, secrets: edited });
		expect(res.status).toBe(200);
		const answered = await res.text();
		const rows = await d.select().from(appEnv).where(eq(appEnv.appName, "api"));
		expect(rows.map((r) => [r.name, r.scope, r.containerId, r.secret, r.value]).sort()).toEqual([
			["SECRET_ENCRYPTION_KEYS", "workspace", null, true, null],
			["SESSION_SECRET", "workspace", null, true, null],
			["STRIPE_SECRET_KEY", "workspace", null, true, null],
		]);
		expect(rows.every((r) => r.repoId !== null)).toBe(true);
		const sealed = async (name: string) => t.deps.secrets.get("org", rows[0]!.orgId, `app-env:${rows.find((r) => r.name === name)!.id}`);
		const key = (await sealed("SECRET_ENCRYPTION_KEYS"))!;
		expect(key).toMatch(/^k1:[A-Za-z0-9+/]{43}=$/);
		expect(Buffer.from(key.slice(3), "base64")).toHaveLength(32);
		expect(await sealed("STRIPE_SECRET_KEY")).toBeNull();
		expect(await sealed("SESSION_SECRET")).toBeNull();
		// Not in the answer, not in the env list, not on the chat message.
		const listed = await (await alex.get(`/v1/workspaces/${wsId}/apps/env`)).text();
		for (const text of [answered, listed, JSON.stringify(await message())]) expect(text).not.toContain(key.slice(3));
		const entries = (JSON.parse(listed) as { entries: { name: string; app: string; repo: string; secret: boolean; set: boolean; value: string | null }[] }).entries;
		expect(entries.map((e) => [e.name, e.repo, e.app, e.secret, e.set, e.value])).toEqual([
			["SECRET_ENCRYPTION_KEYS", "shop", "api", true, true, null],
			["SESSION_SECRET", "shop", "api", true, false, null],
			["STRIPE_SECRET_KEY", "shop", "api", true, false, null],
		]);

		// Confirming again (the proposal's own secrets this time: no list sent) overwrites nothing and adds nothing.
		expect((await alex.post(confirmPath(3), { layer: "workspace", name: "api", spec: api })).status).toBe(200);
		expect(await d.select().from(appEnv).where(eq(appEnv.appName, "api"))).toHaveLength(3);
		expect(await sealed("SECRET_ENCRYPTION_KEYS")).toBe(key);
		expect(await sealed("SESSION_SECRET")).toBeNull();

		// To a project: its own rows, except for names the workspace already answers for this app.
		const more = [...apiSecrets, { name: "JWT_SECRET", generate: { bytes: 16, encoding: "base64url" } }];
		expect((await alex.post(confirmPath(3), { layer: "project", projectId: ctrId, name: "api", spec: api, secrets: more })).status).toBe(200);
		const project = (await d.select().from(appEnv).where(eq(appEnv.appName, "api"))).filter((r) => r.scope === "container");
		expect(project.map((r) => [r.name, r.containerId])).toEqual([["JWT_SECRET", ctrId]]);
		expect(await t.deps.secrets.get("org", project[0]!.orgId, `app-env:${project[0]!.id}`)).toMatch(/^[A-Za-z0-9_-]{22}$/);
		await d.delete(appConfig).where(eq(appConfig.name, "api"));
	});

	test("the workspace box's yard app config show lists the workspace's apps with their layer", async () => {
		const cli = new BoxCli(t.deps);
		const session = t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: null, kind: "turn", ref: "turn-1", ttlMs: 60_000 });
		// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
		const run = (cli as any).run.bind(cli);
		const shown = (await run(runnerId, { workspaceId: wsId, container: null, session, request: BoxCliOp.parse({ op: "apps.config.show" }) })) as { apps: { repo: string; name: string; source: string }[] };
		// The project's own app stays out: this is what every project of the workspace sees.
		expect(shown.apps.map((a) => [a.repo, a.name, a.source])).toEqual([["shop", "storefront", "workspace"]]);
	});

	test("the box's yard app env lists what an app runs with, a secret's value left out", async () => {
		expect((await alex.put(`/v1/workspaces/${wsId}/apps/shop/storefront/env/SESSION_SECRET`, { value: "s3ss10n-value", secret: true })).status).toBe(200);
		const cli = new BoxCli(t.deps);
		const session = t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: null, kind: "turn", ref: "turn-2", ttlMs: 60_000 });
		// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
		const run = (cli as any).run.bind(cli);
		const shown = (await run(runnerId, { workspaceId: wsId, container: null, session, request: BoxCliOp.parse({ op: "apps.env", app: { repo: "shop", name: "storefront" } }) })) as { repo: string; app: string; issues: number; vars: { name: string; value: string | null; secret: boolean; source: { kind: string; layer: string | null; scope: string | null } }[] };
		expect(shown).toMatchObject({ repo: "shop", app: "storefront", issues: 0 });
		expect(shown.vars.find((v) => v.name === "PORT")).toMatchObject({ value: "3000", secret: false, source: { kind: "injected" } });
		expect(shown.vars.find((v) => v.name === "SESSION_SECRET")).toMatchObject({ value: null, secret: true, source: { kind: "row", layer: "workspace", scope: "app" } });
		expect(JSON.stringify(shown)).not.toContain("s3ss10n-value");
		// A project's box asks for its own project's app, with the project's values over the workspace's.
		const inProject = t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: "checkout", kind: "turn", ref: "turn-3", ttlMs: 60_000 });
		const project = (await run(runnerId, { workspaceId: wsId, container: "checkout", session: inProject, request: BoxCliOp.parse({ op: "apps.env", app: { repo: "shop", name: "storefront" } }) })) as typeof shown;
		expect(project.vars.map((v) => v.name)).toContain("SESSION_SECRET");
	});
});
