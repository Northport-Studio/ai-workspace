/**
 * "Android emulator (KVM)" (`useKvm`): only workspace owners turn it on, only on a runner whose machine has `/dev/kvm`,
 * and the runner is told with `workspace.provision` (`kvm`), which restarts the boxes. Other settings keep it as it is.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { feedbackRunnerLine } from "@yard/shared";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { container, runner, workspace } from "../db/schema/index.ts";
import { feedbackRunnerOf } from "../lib/feedback.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let caps: RunnerCapabilities;
let online = true;
const provisions: { kvm?: boolean; gpu?: boolean; docker?: boolean }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	caps = { os: "linux", arch: "x64", hostname: "box-01", cpus: 16, memBytes: 64 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric", sandboxedDocker: true, kvm: null };
	const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0", capabilities: caps }).returning();
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "menu", title: "Menu", instructions: "Menu", status: "ready", createdBy: alex.id });
	const links = t.deps.links;
	links.isOnline = () => online;
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string, params: { kvm?: boolean }) => {
		if (method === "workspace.provision") provisions.push(params);
		return {};
	}) as never;
});
afterAll(() => t.close());

describe("Android emulator (KVM)", () => {
	test("off by default; the runner card says whether the machine has KVM", async () => {
		const dto = (await (await alex.get(`/v1/workspaces/${wsId}`)).json()) as { useKvm: boolean; runner: { kvm: boolean } };
		expect(dto.useKvm).toBe(false);
		expect(dto.runner.kvm).toBe(false);
	});

	test("a runner without /dev/kvm refuses it, and an offline runner cannot be told", async () => {
		const res = await alex.patch(`/v1/workspaces/${wsId}`, { useKvm: true });
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("no_kvm");
		online = false;
		caps = { ...caps, kvm: { gid: 993 } };
		const offline = await alex.patch(`/v1/workspaces/${wsId}`, { useKvm: true });
		online = true;
		expect(offline.status).toBe(409);
		expect(((await offline.json()) as { code: string }).code).toBe("runner_offline");
		expect(provisions).toHaveLength(0);
	});

	test("only an owner turns it on; the runner hears it, and other settings keep it", async () => {
		caps = { ...caps, kvm: { gid: 993 } };
		expect((await hannah.patch(`/v1/workspaces/${wsId}`, { useKvm: true })).status).toBe(403);
		const res = await alex.patch(`/v1/workspaces/${wsId}`, { useKvm: true });
		expect(res.status).toBe(200);
		expect(((await res.json()) as { useKvm: boolean }).useKvm).toBe(true);
		expect(provisions.at(-1)?.kvm).toBe(true);
		const [row] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
		expect(row!.useKvm).toBe(true);
		// Changing the GPU, Docker or limits sends the same KVM setting again, never drops it.
		await alex.patch(`/v1/workspaces/${wsId}`, { useDocker: true });
		expect(provisions.at(-1)).toMatchObject({ docker: true, kvm: true });
		await alex.patch(`/v1/workspaces/${wsId}`, { limits: { cpus: 4, memoryMb: 8192 } });
		expect(provisions.at(-1)?.kvm).toBe(true);
		expect(feedbackRunnerLine((await feedbackRunnerOf(t.deps, wsId))!)).toEndWith(" · no GPU · KVM");
		expect((await alex.patch(`/v1/workspaces/${wsId}`, { useKvm: false })).status).toBe(200);
		expect(provisions.at(-1)?.kvm).toBe(false);
		expect(feedbackRunnerLine((await feedbackRunnerOf(t.deps, wsId))!)).toEndWith(" · KVM (off for this workspace)");
	});
});

describe("the feedback runner line", () => {
	const base = { kind: "org" as const, version: "0.66.0", driver: "docker" as const, os: "linux", arch: "x64", gpu: false, useGpu: false };
	test("says no KVM when the runner reported none, and nothing for a runner from before it", () => {
		expect(feedbackRunnerLine({ ...base, kvm: false, useKvm: false })).toBe("org runner 0.66.0 · docker · linux/x64 · no GPU · no KVM");
		expect(feedbackRunnerLine(base)).toBe("org runner 0.66.0 · docker · linux/x64 · no GPU");
	});
});
