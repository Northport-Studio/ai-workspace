import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addOrg, listOrgs, migrateToOrgLayout, orgNamespace, ownedBy, removeOrg, rollbackOrgLayout } from "./orgs.ts";
import { QuotaError, QuotaLedger } from "./quota.ts";
import { updatePersistedConfig } from "./persist.ts";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "orgs-")); updatePersistedConfig(dir, { token: "tok-a" }); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("org namespaces", () => {
	it("keeps two orgs apart", () => {
		const a = orgNamespace(dir, "a"), b = orgNamespace(dir, "b");
		expect(a.dir).not.toBe(b.dir);
		expect(a.networkPrefix).toBe("yard-net-a-");
		expect(ownedBy("a", a.label)).toBe(true);
		expect(ownedBy("b", a.label)).toBe(false);
		expect(a.routeKey("x.test")).not.toBe(b.routeKey("x.test"));
		expect(() => orgNamespace(dir, "../x")).toThrow();
	});
});

describe("add-org / remove-org", () => {
	it("stores, refuses duplicates, and removal keeps data", () => {
		addOrg(dir, "b", "tok-b");
		expect(listOrgs(dir).map((o) => o.id)).toEqual(["b"]);
		expect(() => addOrg(dir, "b", "tok-c")).toThrow();
		expect(() => addOrg(dir, "c", "tok-b")).toThrow();
		expect(() => addOrg(dir, "c", "tok-a")).toThrow();
		writeFileSync(join(orgNamespace(dir, "b").dir, "keep"), "1");
		removeOrg(dir, "b");
		expect(listOrgs(dir)).toEqual([]);
		expect(existsSync(join(orgNamespace(dir, "b").dir, "keep"))).toBe(true);
	});
});

describe("layout migration", () => {
	it("moves state with a backup and rolls back", () => {
		mkdirSync(join(dir, "state"));
		writeFileSync(join(dir, "state", "s.json"), "{}");
		expect(migrateToOrgLayout(dir, "a").migrated).toBe(true);
		expect(existsSync(join(dir, "state"))).toBe(false);
		expect(existsSync(join(orgNamespace(dir, "a").dir, "state", "s.json"))).toBe(true);
		expect(migrateToOrgLayout(dir, "a").migrated).toBe(false);
		rollbackOrgLayout(dir);
		expect(readFileSync(join(dir, "state", "s.json"), "utf8")).toBe("{}");
		expect(existsSync(join(dir, "orgs", ".migrated"))).toBe(false);
	});
});

describe("quota ledger", () => {
	it("refuses a start when containers that each fit exceed the total", () => {
		const l = new QuotaLedger("a", { cpu: 4, memoryMb: 4096, boxes: 2 });
		l.admit("c1", { kind: "box", cpu: 2, memoryMb: 2048 });
		l.admit("c2", { kind: "app", cpu: 2, memoryMb: 2048 });
		expect(() => l.admit("c3", { kind: "app", cpu: 1, memoryMb: 1 })).toThrow(QuotaError);
		l.release("c2");
		l.admit("c3", { kind: "app", cpu: 1, memoryMb: 1 });
		expect(l.report().used).toMatchObject({ cpu: 3, apps: 1, boxes: 1 });
	});
	it("checks resize against the sum and counts", () => {
		const l = new QuotaLedger("a", { boxes: 1, memoryMb: 1000 });
		l.admit("c1", { kind: "box", memoryMb: 600 });
		expect(() => l.admit("c2", { kind: "box" })).toThrow(/boxes/);
		expect(() => l.check({ kind: "box", memoryMb: 1200, replaces: { memoryMb: 600 } })).toThrow(/memoryMb/);
		l.check({ kind: "box", memoryMb: 900, replaces: { memoryMb: 600 } });
	});
	it("unset means unlimited", () => {
		const l = new QuotaLedger("a");
		for (let i = 0; i < 50; i++) l.admit(`c${i}`, { kind: "app", cpu: 64, memoryMb: 1e6 });
	});
});

describe("quota config", () => {
	it("RUNNER_QUOTA_* env sets limits; unset stays unlimited", async () => {
		const { loadConfig } = await import("./config.ts");
		const base = { RUNNER_DATA_DIR: "/tmp/yard-quota-cfg", RUNNER_DRIVER: "process", RUNNER_UNSAFE_NO_ISOLATION: "1" };
		expect(loadConfig(base).quota).toEqual({});
		expect(loadConfig({ ...base, RUNNER_QUOTA_BOXES: "3", RUNNER_QUOTA_CPU: "8", RUNNER_QUOTA_MEMORY_MB: "16384" }).quota).toEqual({ boxes: 3, cpu: 8, memoryMb: 16384 });
	});
});

describe("quota resize and reporting", () => {
	it("refuses a resize that would pass the total and reports every change", () => {
		const l = new QuotaLedger("a", { cpu: 4 });
		let changes = 0;
		l.onChange = () => changes++;
		l.admit("b1", { kind: "box", cpu: 1, memoryMb: 100, tag: "ws1" });
		l.admit("b2", { kind: "box", cpu: 1, memoryMb: 100, tag: "ws1" });
		l.admit("b3", { kind: "box", cpu: 1, memoryMb: 100, tag: "ws2" });
		expect(changes).toBe(3);
		// ws1 has two boxes: 3 cores each would bring the sum to 9 > 4, though 3 fits one container.
		expect(() => l.checkResize("ws1", 3, null)).toThrow(QuotaError);
		l.checkResize("ws1", 1.5, null);
		l.release("b3");
		expect(changes).toBe(4);
		expect(l.report()).toMatchObject({ orgId: "a", used: { boxes: 2, cpu: 2 }, limit: { cpu: 4 } });
	});
});

describe("adopting the per-org layout at start", () => {
	it("moves state and the vault key, points the config at orgs/default, removes old boxes once, and loadConfig then follows", async () => {
		const { adoptOrgLayout } = await import("./orgs.ts");
		const { loadConfig } = await import("./config.ts");
		mkdirSync(join(dir, "state"));
		writeFileSync(join(dir, "state", "owner.json"), JSON.stringify({ instanceId: "inst1", runnerId: null }));
		mkdirSync(join(dir, "home", "yws-1"), { recursive: true });
		writeFileSync(join(dir, "vault.key"), "{}");
		const env = { RUNNER_DATA_DIR: dir, RUNNER_DRIVER: "docker" };
		const config = loadConfig(env);
		expect(config.orgDir).toBeUndefined();
		const calls: string[][] = [];
		const exec = async (argv: string[]) => {
			calls.push(argv);
			return { code: 0, stdout: argv[1] === "ps" ? "c1\nc2\n" : "", stderr: "" } as never;
		};
		const first = await adoptOrgLayout(config, exec);
		expect(first.migrated).toBe(true);
		expect(config).toMatchObject({ orgId: "default", orgDir: join(dir, "orgs", "default"), homeRoot: join(dir, "orgs", "default", "home") });
		expect(existsSync(join(dir, "orgs", "default", "state", "owner.json"))).toBe(true);
		expect(existsSync(join(dir, "orgs", "default", "vault.key"))).toBe(true);
		expect(existsSync(join(dir, "orgs", "default", "home", "yws-1"))).toBe(true);
		expect(calls).toEqual([["docker", "ps", "-aq", "--filter", "label=yard.runner=inst1"], ["docker", "rm", "-f", "c1", "c2"]]);
		// Later starts change nothing and remove nothing.
		calls.length = 0;
		expect((await adoptOrgLayout(loadConfig(env), exec)).migrated).toBe(false);
		expect(calls).toEqual([]);
		expect(loadConfig(env)).toMatchObject({ orgId: "default", orgDir: join(dir, "orgs", "default") });
		rollbackOrgLayout(dir);
		expect(existsSync(join(dir, "state", "owner.json"))).toBe(true);
		expect(existsSync(join(dir, "vault.key"))).toBe(true);
		expect(loadConfig(env).orgDir).toBeUndefined();
	});
});
