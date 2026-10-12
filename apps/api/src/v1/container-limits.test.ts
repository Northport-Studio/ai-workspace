/**
 * A project's own limits for its box (`PATCH /v1/containers/:id` with `limits`): only workspace owners set them, the
 * runner is told every project's overrides with the workspace's limits, and the project's value wins over the
 * workspace's. A box that starts small gets one chat line per limit setting.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { effectiveLimits } from "@yard/shared";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import { chat, chatMessage, container, runner, workspace } from "../db/schema/index.ts";
import { containerLimitsOf, limitsOf } from "../lib/workspaces.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let runnerId: string;
let projectId: string;
const provisions: { limits?: unknown; projects?: Record<string, unknown> }[] = [];
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 16, memBytes: 64 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.19.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId, createdBy: alex.id, limitCpus: 2, limitMemoryMb: 4096 }).returning();
	wsId = ws!.id;
	const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "menu", title: "Menu", instructions: "Menu", status: "ready", createdBy: alex.id }).returning();
	projectId = ctr!.id;

	const links = t.deps.links;
	links.isOnline = () => true;
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string, params: { limits?: unknown; projects?: Record<string, unknown> }) => {
		if (method === "workspace.provision") provisions.push(params);
		return {};
	}) as never;
});
afterAll(() => t.close());

describe("a project's own limits", () => {
	test("only an owner sets them; the runner hears every project's overrides; the project's value wins", async () => {
		const limits = { cpus: 8, memoryMb: 16384, shmMb: 2048 };
		expect((await hannah.patch(`/v1/containers/${projectId}`, { limits })).status).toBe(403);
		// Renaming stays open to editors.
		expect((await hannah.patch(`/v1/containers/${projectId}`, { title: "Menu bar" })).status).toBe(200);
		expect((await alex.patch(`/v1/containers/${projectId}`, {})).status).toBe(400);

		const res = await alex.patch(`/v1/containers/${projectId}`, { limits: { cpus: null, memoryMb: 16384, shmMb: 2048 } });
		expect(res.status).toBe(200);
		expect(((await res.json()) as { limits: unknown }).limits).toEqual({ cpus: null, memoryMb: 16384, shmMb: 2048 });
		expect(provisions.at(-1)).toMatchObject({ limits: { cpus: 2, memoryMb: 4096, shmMb: null }, projects: { menu: { cpus: null, memoryMb: 16384, shmMb: 2048 } } });

		const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
		const [ctr] = await t.deps.db.select().from(container).where(eq(container.id, projectId));
		// Memory and /dev/shm are the project's; the CPU limit it left null is the workspace's.
		expect(effectiveLimits(limitsOf(ws!), containerLimitsOf(ctr!))).toEqual({ cpus: 2, memoryMb: 16384, shmMb: 2048 });

		// Back to the workspace's: the override goes from what the runner is told.
		await alex.patch(`/v1/containers/${projectId}`, { limits: { cpus: null, memoryMb: null, shmMb: null } });
		expect(provisions.at(-1)?.projects).toEqual({});
	});

	test("a small box is said once in the project's chat per limit setting, with what it has", async () => {
		const lines = async () =>
			(await t.deps.db.select({ text: chatMessage.text, meta: chatMessage.meta }).from(chatMessage).innerJoin(chat, eq(chat.id, chatMessage.chatId)).where(and(eq(chat.containerId, projectId), eq(chatMessage.role, "system")))).filter((m) => m.meta.resources);
		const started = () => (t.deps.chats as unknown as { onBoxStatus(runnerId: string, p: unknown): Promise<void> }).onBoxStatus(runnerId, { workspaceId: wsId, container: "menu", running: true });
		await started();
		await started();
		const said = await lines();
		expect(said.map((l) => l.text)).toEqual(["This project's box has 4 GB memory, 2 CPUs and 1 GB /dev/shm. Type checks and browser tests in large repositories may run out of memory or time out."]);
		expect(said[0]!.meta.resources).toEqual({ cpus: 2, memoryMb: 4096, shmMb: 1024 });

		// Bigger now: nothing to say. Smaller again in another way: said again.
		await t.deps.db.update(container).set({ limitCpus: 8, limitMemoryMb: 16384 }).where(eq(container.id, projectId));
		await started();
		expect(await lines()).toHaveLength(1);
		await t.deps.db.update(container).set({ shmMb: 128 }).where(eq(container.id, projectId));
		await started();
		expect((await lines()).map((l) => l.text).at(-1)).toBe("This project's box has 16 GB memory, 8 CPUs and 128 MB /dev/shm. Type checks and browser tests in large repositories may run out of memory or time out.");
	});
});

describe("verification depth", () => {
	test("standard by default for the workspace, set by its owner; a project's own wins until it is cleared", async () => {
		const ws = (await (await alex.get(`/v1/workspaces/${wsId}`)).json()) as { verificationDepth: string };
		expect(ws.verificationDepth).toBe("standard");
		expect((await alex.patch(`/v1/workspaces/${wsId}`, { verificationDepth: "everything" })).status).toBe(400);
		expect((await (await alex.patch(`/v1/workspaces/${wsId}`, { verificationDepth: "quick" })).json()) as { verificationDepth: string }).toMatchObject({ verificationDepth: "quick" });

		// A project editor sets the project's own; null gives it the workspace's again.
		const own = await hannah.patch(`/v1/containers/${projectId}`, { verificationDepth: "thorough" });
		expect(own.status).toBe(200);
		expect(((await own.json()) as { verificationDepth: string | null }).verificationDepth).toBe("thorough");
		const [row] = await t.deps.db.select({ depth: container.verificationDepth }).from(container).where(eq(container.id, projectId));
		expect(row!.depth).toBe("thorough");
		const cleared = await hannah.patch(`/v1/containers/${projectId}`, { verificationDepth: null });
		expect(((await cleared.json()) as { verificationDepth: string | null }).verificationDepth).toBeNull();
	});
});
