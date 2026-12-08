/**
 * "Docker inside containers" (`useDocker`): only workspace owners turn it on, only on a runner whose Docker has the
 * Sysbox runtime, and the runner is told with `workspace.provision` (`docker`), which restarts the boxes. The prompt's
 * side is in `lib/chat/prompt.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { container, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let caps: RunnerCapabilities;
const provisions: { docker?: boolean }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	caps = { os: "linux", arch: "x64", hostname: "box-01", cpus: 16, memBytes: 64 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric", sandboxedDocker: false };
	const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0", capabilities: caps }).returning();
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "menu", title: "Menu", instructions: "Menu", status: "ready", createdBy: alex.id });
	const links = t.deps.links;
	links.isOnline = () => true;
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string, params: { docker?: boolean }) => {
		if (method === "workspace.provision") provisions.push(params);
		return {};
	}) as never;
});
afterAll(() => t.close());

describe("Docker inside containers", () => {
	test("off by default; the runner card says whether the runner can do it", async () => {
		const dto = (await (await alex.get(`/v1/workspaces/${wsId}`)).json()) as { useDocker: boolean; runner: { sandboxedDocker: boolean } };
		expect(dto.useDocker).toBe(false);
		expect(dto.runner.sandboxedDocker).toBe(false);
	});

	test("a runner without Sysbox refuses it", async () => {
		const res = await alex.patch(`/v1/workspaces/${wsId}`, { useDocker: true });
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("no_sandboxed_docker");
		expect(provisions).toHaveLength(0);
	});

	test("only an owner turns it on; the runner hears it", async () => {
		caps = { ...caps, sandboxedDocker: true };
		expect((await hannah.patch(`/v1/workspaces/${wsId}`, { useDocker: true })).status).toBe(403);
		const res = await alex.patch(`/v1/workspaces/${wsId}`, { useDocker: true });
		expect(res.status).toBe(200);
		expect(((await res.json()) as { useDocker: boolean }).useDocker).toBe(true);
		expect(provisions.at(-1)?.docker).toBe(true);
		const [row] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
		expect(row!.useDocker).toBe(true);
		// Every later provision carries it, so a restarted runner keeps it.
		await alex.patch(`/v1/workspaces/${wsId}`, { limits: { cpus: 4, memoryMb: 8192 } });
		expect(provisions.at(-1)?.docker).toBe(true);
		expect((await alex.patch(`/v1/workspaces/${wsId}`, { useDocker: false })).status).toBe(200);
		expect(provisions.at(-1)?.docker).toBe(false);
	});
});
