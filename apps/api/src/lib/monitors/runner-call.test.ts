import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { org, runner, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { createTestApp, type TestApp } from "../../testing/harness.ts";
import { callMonitor, monitorRunner } from "./runner-call.ts";

let t: TestApp;
const ws: Record<string, string> = {};

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	const [u] = await db.insert(user).values({ email: "rc@northport.dev", name: "RC", passwordHash: "x" }).returning();
	const [o] = await db.insert(org).values({ slug: "rc", name: "RC" }).returning();
	for (const [name, scope, version] of [["own", "org", "0.22.0"], ["official", "official", "0.22.1"], ["old", "org", "0.21.0"], ["personal", "personal", "0.23.0"]] as const) {
		const [r] = await db.insert(runner).values({ scope, orgId: scope === "official" ? null : o!.id, ownerId: scope === "personal" ? u!.id : null, name, tokenHash: `h-${name}`, version, capabilities: {} as RunnerCapabilities }).returning();
		const [w] = await db.insert(workspace).values({ orgId: o!.id, slug: name, name, status: "ready", runnerId: r!.id, createdBy: u!.id }).returning();
		ws[name] = w!.id;
	}
});
afterAll(() => t.close());

const online = (deps: TestApp["deps"]) => ({ db: deps.db, links: { isOnline: () => true, version: () => null } }) as unknown as Pick<AppDeps, "db" | "links">;

describe("which runner a workspace's monitors use", () => {
	test("org and personal runners may reach private addresses; official runners may not", async () => {
		expect((await monitorRunner(online(t.deps), ws.own!)).allowPrivate).toBe(true);
		expect((await monitorRunner(online(t.deps), ws.personal!)).allowPrivate).toBe(true);
		expect((await monitorRunner(online(t.deps), ws.official!)).allowPrivate).toBe(false);
	});

	test("a runner older than 0.22.0 gets 409 runner_outdated, and an offline one runner_offline", async () => {
		await expect(monitorRunner(online(t.deps), ws.old!)).rejects.toMatchObject({ status: 409, code: "runner_outdated" });
		await expect(monitorRunner(t.deps, ws.own!)).rejects.toMatchObject({ status: 409, code: "runner_offline" });
	});

	test("a runner that does not know the method is outdated too", async () => {
		const { RequestError } = await import("@yard/shared");
		const links = { call: async () => Promise.reject(new RequestError(400, "unknown_method", "no")) } as unknown as AppDeps["links"];
		await expect(callMonitor({ links }, "rnr_x", "monitor.run", {} as never, 1000)).rejects.toMatchObject({ status: 409, code: "runner_outdated" });
	});
});
