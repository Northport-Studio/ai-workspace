import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readOwner } from "./data-dir-owner.ts";
import { OrgSessions } from "./org-sessions.ts";
import { addOrg, applyAddOrg, listOrgs, orgNamespace, planAddOrg } from "./orgs.ts";
import { loadPersistedConfig } from "./persist.ts";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";
import { StateFile } from "./state.ts";


describe("state files", () => {
	test("two writers of one state file keep each other's entries and never hand an id out twice", () => {
		const file = join(mkdtempSync(join(tmpdir(), "yard-state-")), "posix.json");
		const initial = () => ({ nextUid: 100, users: {} as Record<string, { uid: number }> });
		const a = new StateFile(file, initial());
		const b = new StateFile(file, initial());
		a.update((s) => void (s.users.ws_a = { uid: s.nextUid++ }));
		b.update((s) => void (s.users.ws_b = { uid: s.nextUid++ }));
		const disk = JSON.parse(readFileSync(file, "utf8"));
		expect(Object.keys(disk.users).sort()).toEqual(["ws_a", "ws_b"]);
		expect(disk.users.ws_a.uid).not.toBe(disk.users.ws_b.uid);
		// And the first writer sees the second one's entry on its next read.
		expect(a.get().users.ws_b).toBeDefined();
	});
});

describe("a data directory belongs to one runner", () => {
	let stack: TestStack;
	let alex: Person;
	let orgId: string;
	const extra: TestRunner[] = [];

	beforeAll(async () => {
		stack = await bootStack();
		alex = await stack.signUp("alex@northport.dev", "Alex Kim");
		orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	});
	afterAll(async () => {
		for (const r of extra) await r.stop();
		await stack.stop();
	});

	test("a second runner on the same data directory refuses to serve and leaves the workspaces alone", async () => {
		const first = await stack.startRunner(alex, orgId, "first");
		const wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: first.runnerId } })).id;
		await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
		expect(readOwner(first.test.dataDir)?.runnerId).toBe(first.runnerId);
		await first.test.stop();

		// Another runner (its own id and token) pointed at the first one's data directory.
		const created = await alex.json<{ runner: { id: string }; token: string }>(`/v1/orgs/${orgId}/runners`, { json: { name: "second" } });
		const second = createTestRunner({ RUNNER_DATA_DIR: first.test.dataDir });
		extra.push(second);
		let fatal: string | null = null;
		const link = second.runner.connect(stack.api.url, created.token, { backoffMinMs: 40, onFatal: (reason) => void (fatal = reason) });
		await until(() => fatal !== null, 10_000, "the refusal");
		expect(fatal!).toContain(first.runnerId);
		expect(link.connected).toBe(false);
		// Still the first runner's, with its workspace mapped and its files in place.
		expect(readOwner(first.test.dataDir)?.runnerId).toBe(first.runnerId);
		const account = first.test.runner.accounts.lookup(wsId);
		expect(account).not.toBeNull();
		expect(existsSync(account!.home)).toBe(true);
	});

	test("a stale copy is kept while the runner the workspace is placed on has none", async () => {
		const holder = await stack.startRunner(alex, orgId, "holder");
		const elsewhere = await stack.startRunner(alex, orgId, "elsewhere");
		const wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Mapped elsewhere", runnerId: holder.runnerId } })).id;
		await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
		// The database places it on a runner that does not have it (a lost mapping on that side).
		const workspaces = stack.api.deps.workspaces as unknown as { set(id: string, patch: { runnerId: string }): Promise<unknown>; releaseMoved(runnerId: string): Promise<void> };
		await workspaces.set(wsId, { runnerId: elsewhere.runnerId });
		await workspaces.releaseMoved(holder.runnerId);
		const account = holder.test.runner.accounts.lookup(wsId);
		expect(account).not.toBeNull();
		expect(existsSync(account!.home)).toBe(true);
	});

	test("an added org whose runner was deleted in Yard is saved as failed, then taken over by add-org with a new token", async () => {
		const host = await stack.startRunner(alex, orgId, "host");
		const otherOrg = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "130point" } })).id;
		const old = await alex.json<{ runner: { id: string }; token: string }>(`/v1/orgs/${otherOrg}/runners`, { json: { name: "old" } });
		const fatal: string[] = [];
		const sessions = new OrgSessions(host.test.runner, host.test.config, { apiUrl: stack.api.url, onFatal: (_id, reason) => void fatal.push(reason) });
		try {
			addOrg(host.test.dataDir, otherOrg, old.token);
			await sessions.sync();
			const orgDir = orgNamespace(host.test.dataDir, otherOrg).dir;
			await until(() => readOwner(orgDir)?.runnerId === old.runner.id, 10_000, "the old runner claims its directory");

			// Removed in Yard before it was ever set up properly: the session is refused for good.
			await alex.json(`/v1/orgs/${otherOrg}/runners/${old.runner.id}`, { method: "DELETE" });
			await until(() => !!listOrgs(host.test.dataDir)[0]?.failed, 10_000, "the failure is saved");
			expect(sessions.ids).toEqual([]);
			// Not opened again in a loop.
			expect((await sessions.sync()).opened).toEqual([]);

			// A new runner for the org, added again: the old token is refused, so its directory is released.
			const fresh = await alex.json<{ runner: { id: string }; token: string }>(`/v1/orgs/${otherOrg}/runners`, { json: { name: "new" } });
			const plan = planAddOrg(loadPersistedConfig(host.test.dataDir), otherOrg, fresh.token, { next: { ok: true, runnerId: fresh.runner.id }, previous: { ok: false, refused: true, reason: "the API rejected this runner's token" }, owner: readOwner(orgDir)?.runnerId ?? null });
			expect(plan).toMatchObject({ action: "update", release: old.runner.id });
			applyAddOrg(host.test.dataDir, otherOrg, fresh.token, plan);
			fatal.length = 0;
			expect((await sessions.sync()).opened).toEqual([otherOrg]);
			await until(() => readOwner(orgDir)?.runnerId === fresh.runner.id, 10_000, "the new runner claims the directory");
			await until(async () => (await alex.json<{ runners: { id: string; online: boolean }[] }>(`/v1/orgs/${otherOrg}/runners`)).runners.some((r) => r.id === fresh.runner.id && r.online), 10_000, "the new runner online");
			expect(fatal).toEqual([]);
			expect(listOrgs(host.test.dataDir)[0]?.failed).toBeUndefined();
		} finally {
			await sessions.stop();
		}
	});
});
