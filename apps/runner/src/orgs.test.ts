import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureOwner, readOwner, verifyOwner } from "./data-dir-owner.ts";
import { addOrg, applyAddOrg, listOrgs, migrateToOrgLayout, orgNamespace, ownedBy, planAddOrg, removeOrg, rollbackOrgLayout } from "./orgs.ts";
import { QuotaError, QuotaLedger } from "./quota.ts";
import { loadPersistedConfig, tokenHash, updatePersistedConfig } from "./persist.ts";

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

describe("add-org again (planAddOrg)", () => {
	const ok = (runnerId: string) => ({ ok: true as const, runnerId });
	const refused = { ok: false as const, refused: true, reason: "the API rejected this runner's token" };
	const unreachable = { ok: false as const, refused: false, reason: "could not reach https://api.test" };
	const saved = () => loadPersistedConfig(dir);
	beforeEach(() => addOrg(dir, "b", "tok-b-old"));

	it("adds an org that is not listed, and refuses a token the API refused", () => {
		expect(planAddOrg(saved(), "c", "tok-c", { next: ok("rnr_c") })).toEqual({ action: "add", release: null });
		expect(planAddOrg(saved(), "c", "tok-c", { next: refused })).toMatchObject({ action: "refuse", reason: expect.stringContaining("rejected") });
	});

	it("leaves the same token, or one it replaced, as it is", () => {
		expect(planAddOrg(saved(), "b", "tok-b-old")).toEqual({ action: "unchanged" });
		applyAddOrg(dir, "b", "tok-b-new", planAddOrg(saved(), "b", "tok-b-new", { next: ok("rnr_b"), previous: ok("rnr_b") }));
		expect(planAddOrg(saved(), "b", "tok-b-old")).toEqual({ action: "unchanged" });
	});

	it("updates a rotated token of the same runner without asking", () => {
		const plan = planAddOrg(saved(), "b", "tok-b-new", { next: ok("rnr_b"), previous: ok("rnr_b"), owner: "rnr_b" });
		expect(plan).toEqual({ action: "update", replaces: null, release: null });
		applyAddOrg(dir, "b", "tok-b-new", plan);
		const entry = listOrgs(dir).find((o) => o.id === "b")!;
		expect(entry.token).toBe("tok-b-new");
		expect(entry.replacedTokens).toContain(tokenHash("tok-b-old"));
	});

	it("replaces a deleted runner and releases the directory it claimed", () => {
		const orgDir = orgNamespace(dir, "b").dir;
		verifyOwner(orgDir, "rnr_old", "tok-b-old", "b");
		updatePersistedConfig(dir, { orgs: listOrgs(dir).map((o) => ({ ...o, failed: { reason: "x", at: "now", token: tokenHash(o.token), owner: "rnr_old" } })) });
		const plan = planAddOrg(saved(), "b", "tok-b-new", { next: ok("rnr_new"), previous: refused, owner: "rnr_old" });
		expect(plan).toEqual({ action: "update", replaces: "rnr_old", release: "rnr_old" });
		applyAddOrg(dir, "b", "tok-b-new", plan);
		expect(readOwner(orgDir)?.runnerId).toBeNull();
		expect(listOrgs(dir).find((o) => o.id === "b")!.failed).toBeUndefined();
		// The new runner now claims it on its first connection.
		expect(verifyOwner(orgDir, "rnr_new", "tok-b-new", "b")).toBeNull();
	});

	it("asks before replacing a runner that still works, and --replace goes ahead", () => {
		const checks = { next: ok("rnr_new"), previous: ok("rnr_live"), owner: "rnr_live" };
		expect(planAddOrg(saved(), "b", "tok-b-new", checks)).toMatchObject({ action: "confirm", runnerId: "rnr_live" });
		expect(() => applyAddOrg(dir, "b", "tok-b-new", planAddOrg(saved(), "b", "tok-b-new", checks))).toThrow(/still works/);
		expect(listOrgs(dir).find((o) => o.id === "b")!.token).toBe("tok-b-old");
		expect(planAddOrg(saved(), "b", "tok-b-new", { ...checks, replace: true })).toEqual({ action: "update", replaces: "rnr_live", release: "rnr_live" });
	});

	it("changes nothing when the API cannot be asked or refuses the new token", () => {
		expect(planAddOrg(saved(), "b", "tok-b-new", { next: unreachable })).toMatchObject({ action: "refuse", reason: expect.stringContaining("nothing was changed") });
		expect(planAddOrg(saved(), "b", "tok-b-new", { next: ok("rnr_b"), previous: unreachable })).toMatchObject({ action: "refuse" });
		expect(planAddOrg(saved(), "b", "tok-b-new", { next: refused, previous: ok("rnr_b") })).toMatchObject({ action: "refuse", reason: expect.stringContaining("refused") });
		expect(listOrgs(dir).find((o) => o.id === "b")!.token).toBe("tok-b-old");
	});

	it("still refuses a token another org or the first org uses", () => {
		addOrg(dir, "c", "tok-c");
		expect(planAddOrg(saved(), "b", "tok-c", { next: ok("rnr_c"), previous: refused })).toMatchObject({ action: "refuse", reason: expect.stringContaining("another org") });
		expect(planAddOrg(saved(), "b", "tok-a", { next: ok("rnr_a"), previous: refused })).toMatchObject({ action: "refuse" });
	});

	it("asks before a new org takes over a directory another runner claimed", () => {
		const orgDir = orgNamespace(dir, "c").dir;
		verifyOwner(orgDir, "rnr_prev", "tok-prev", "c");
		expect(planAddOrg(saved(), "c", "tok-c", { next: ok("rnr_c"), owner: "rnr_prev" })).toMatchObject({ action: "confirm" });
		expect(planAddOrg(saved(), "c", "tok-c", { next: ok("rnr_c"), owner: "rnr_prev", replace: true })).toEqual({ action: "add", release: "rnr_prev" });
	});
});

describe("owner refusal", () => {
	it("tells a secondary org how to take its directory over, not to set RUNNER_DATA_DIR", () => {
		const orgDir = orgNamespace(dir, "b").dir;
		ensureOwner(orgDir);
		verifyOwner(orgDir, "rnr_old", "tok-old", "b");
		const reason = verifyOwner(orgDir, "rnr_new", "tok-new", "b")!;
		expect(reason).toContain("yard runner adopt-data-dir --org b --yes");
		expect(reason).toContain("yard runner add-org b <token>");
		expect(reason).not.toContain("RUNNER_DATA_DIR");
		verifyOwner(dir, "rnr_first", "tok-a");
		expect(verifyOwner(dir, "rnr_other", "tok-x")).toContain("RUNNER_DATA_DIR");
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
