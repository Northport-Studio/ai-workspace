import { describe, expect, test } from "bun:test";
import { buildDigest } from "./digest.ts";
import eks from "./__fixtures__/eks-3412.json";
import openstatus from "./__fixtures__/openstatus-2650.json";
import { fixtureSource } from "./testing.ts";

const byId = (digest: Awaited<ReturnType<typeof buildDigest>>, id: string) => digest.changes.find((c) => c.id === id || c.id.startsWith(id));

describe("openstatus #2650 (env, migration, cron, routes)", async () => {
	const digest = await buildDigest(fixtureSource(openstatus));

	test("before you deploy: the migration, env added and removed, the cron and the routes", () => {
		const types = digest.setup.map((s) => s.type);
		expect(types).toEqual(["migration", "envNew", "envRemoved", "cron", "routes"]);
		const [migration, envNew, envRemoved, cron, routes] = digest.setup;
		expect(migration!.paths).toEqual(["packages/db/drizzle/0086_robust_quicksilver.sql"]);
		expect(migration!.detail).toContain("creates 4 tables");
		expect(envNew!.title).toContain("DASHBOARD_URL, OAUTH_ISSUER");
		expect(envNew!.snippet).toBe("DASHBOARD_URL=\nOAUTH_ISSUER=");
		expect(envRemoved!.title).toContain("CLICKHOUSE_PASSWORD, CLICKHOUSE_URL, CLICKHOUSE_USERNAME");
		expect(cron!.snippet).toBe("41 3 * * *");
		expect(cron!.title).toContain("oauth-prune");
		expect(routes!.snippet).toContain("GET /oauth-prune");
		expect(routes!.paths).toContain("apps/server/src/routes/oauth/index.ts");
	});

	test("folds the snapshot, the journal, the lockfile and next-env.d.ts, each with a proof that holds", () => {
		const folded = digest.changes.filter((c) => c.group === "folded");
		expect(folded.map((c) => c.id).sort()).toEqual(["apps/dashboard/next-env.d.ts", "deno.lock", "packages/db/drizzle/meta/0086_snapshot.json", "packages/db/drizzle/meta/_journal.json"]);
		for (const c of folded) expect(c.proof?.holds).toBe(true);
		const snapshot = byId(digest, "packages/db/drizzle/meta/0086_snapshot.json")!;
		expect(snapshot.meaning?.type).toBe("snapshot");
		if (snapshot.meaning?.type === "snapshot") expect(snapshot.meaning.tables.filter((t) => t.status === "new").map((t) => t.name).sort()).toEqual(["oauth_authorization_code", "oauth_client", "oauth_grant", "oauth_session"]);
		const lock = byId(digest, "deno.lock")!;
		expect(lock.meaning?.type === "lockfile" && lock.meaning.added.map((p) => p.name)).toEqual(["jsr:@std/yaml"]);
	});

	test("the extraction from resolveActiveWorkspace is one change, with the condition it added", () => {
		const c = byId(digest, "packages/api/src/auth/resolve-active-workspace.ts#function:resolveActiveWorkspace")!;
		expect(c.group).toBe("readFirst");
		expect(c.kind).toMatch(/^Extracted, \d conditions? added$/);
		expect(c.summary).toContain("resolveUserWorkspaces");
		expect(c.hunks.some((h) => h.header.includes("resolveUserWorkspaces"))).toBe(true);
		expect(digest.changes.some((x) => x.id.endsWith("#function:resolveUserWorkspaces"))).toBe(false);
	});

	test("Read first is ordered riskiest first, and every reach says how it was measured", () => {
		const first = digest.changes.filter((c) => c.group === "readFirst");
		for (let i = 1; i < first.length; i++) expect(first[i - 1]!.risk.score).toBeGreaterThanOrEqual(first[i]!.risk.score);
		expect(first[0]!.id).toContain("middlewares/auth.ts");
		for (const c of digest.changes) if (c.reach) {
			expect(c.reach.measured).toBe("text");
			expect(c.reach.note).toContain(`at ${"b".repeat(7)}`);
		}
	});

	test("the SQL grammar's failure leaves the migration as lines, never folded, and named", () => {
		const sql = byId(digest, "packages/db/drizzle/0086_robust_quicksilver.sql")!;
		expect(sql.readAs).toBe("Lines");
		expect(sql.group).not.toBe("folded");
		expect(digest.stats.unparsed.map((u) => u.path)).toContain("apps/server/.env.example");
	});

	test("tests are listed apart and the stats add up", () => {
		expect(byId(digest, "apps/server/src/libs/middlewares/credentials.test.ts")!.group).toBe("tests");
		expect(digest.stats.setupSteps).toBe(5);
		expect(digest.stats.linesToRead).toBe(digest.changes.filter((c) => c.group === "readFirst").reduce((n, c) => n + c.additions + c.deletions, 0));
	});

	test("the same commit gives the same digest", async () => {
		expect(JSON.stringify(await buildDigest(fixtureSource(openstatus)))).toBe(JSON.stringify(digest));
	});
});

describe("terraform-aws-eks #3412 (versions, inputs)", async () => {
	const digest = await buildDigest(fixtureSource(eks));

	test("versions: Terraform and the providers, with the files that changed them", () => {
		const versions = digest.setup.filter((s) => s.type === "versions");
		expect(versions.map((v) => v.title)).toEqual(["Terraform >= 1.5.7 (was >= 1.3.2)", "Provider aws >= 6.0 (was >= 5.95, < 6.0.0)", "Provider helm >= 3.0.0 (was >= 2.7, < 3.0.0)", "Provider tls >= 4.0 (was >= 3.0)"]);
		expect(versions[0]!.paths).toEqual(["examples/karpenter/versions.tf", "modules/fargate-profile/versions.tf", "versions.tf"]);
	});

	test("inputs: renames paired by a named rule, the removed module and the upgrade guide", () => {
		const inputs = digest.setup.find((s) => s.type === "inputs" && s.paths[0] === "variables.tf")!;
		expect(inputs).toBeDefined();
		expect(inputs.snippet).toContain("cluster_name → name");
		expect(digest.setup.find((s) => s.type === "removed")?.title).toBe("modules/aws-auth removed");
		expect(digest.setup.find((s) => s.type === "guide")?.paths).toEqual(["docs/UPGRADE-21.0.md"]);
		const change = byId(digest, "variables.tf#inputs")!;
		expect(change.kind).toBe("Breaking");
		expect(change.meaning?.type).toBe("renames");
		if (change.meaning?.type === "renames") {
			const row = change.meaning.rows.find((r) => r.before === "cluster_name")!;
			expect(row).toEqual({ before: "cluster_name", after: "name", pairedBy: "Same body", guess: false });
			expect(change.meaning.rows.filter((r) => r.pairedBy === "Prefix dropped").length).toBeGreaterThan(0);
		}
	});

	test("an identical edit in many places is one Same edit change", () => {
		const same = digest.changes.filter((c) => c.group === "sameEdit");
		expect(same.length).toBeGreaterThan(0);
		for (const c of same) {
			expect(c.kind).toMatch(/^Same edit ×\d+$/);
			expect(c.proof?.holds).toBe(true);
		}
	});
});
