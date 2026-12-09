/**
 * "Docker inside containers" (`useDocker`) and "Android emulator (KVM)" (`useKvm`): only workspace owners turn them
 * on, only on a runner whose Docker has the Sysbox runtime / whose machine has `/dev/kvm`, and the runner is told with
 * `workspace.provision` (`docker`, `kvm`), which restarts the boxes. Other settings keep each as it is. The prompt's
 * side of Docker is in `lib/chat/prompt.test.ts`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { feedbackRunnerLine } from "@yard/shared";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { container, workspace } from "../db/schema/index.ts";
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
	const orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Lee");
	caps = { os: "linux", arch: "x64", hostname: "box-01", cpus: 16, memBytes: 64 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric", sandboxedDocker: false, kvm: null };
	wsId = await t.addWorkspace(orgId, alex, { runnerId: await t.addRunner(orgId, { capabilities: caps }) });
	await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "menu", title: "Menu", instructions: "Menu", status: "ready", createdBy: alex.id });
	const links = t.deps.links;
	links.isOnline = () => online;
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string, params: { kvm?: boolean; docker?: boolean }) => {
		if (method === "workspace.provision") provisions.push(params);
		return {};
	}) as never;
});
afterAll(() => t.close());
beforeEach(() => {
	provisions.length = 0;
});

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
