import { beforeEach, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "@yard/shared/testing";
import { loadConfig } from "./config.ts";
import { OrgSessions, sessionConfig, stillFailed } from "./org-sessions.ts";
import { addOrg, applyAddOrg, listOrgs, planAddOrg, removeOrg } from "./orgs.ts";
import { loadPersistedConfig, tokenHash, updatePersistedConfig } from "./persist.ts";
import { Runner } from "./runner.ts";

let dir = "";
const env = () => ({ RUNNER_DATA_DIR: dir, RUNNER_DRIVER: "process", RUNNER_UNSAFE_NO_ISOLATION: "1", RUNNER_POSIX_MODE: "off", RUNNER_BOX_IDLE_MINUTES: "0", RUNNER_ENABLE_FAKE_AGENT: "1", RUNNER_LOAD_GATE: "0" });
beforeEach(() => {
	dir = tempDir("org-sessions-");
	updatePersistedConfig(dir, { token: "tok-primary-0001" });
});

const provision = (runner: Runner, workspaceId: string, orgId: string) => runner.accounts.ensureWorkspace({ workspaceId, orgId });

describe("org sessions", () => {
	it("derives a config with its own directory, homes, token and docker label, and no second direct server", () => {
		const base = loadConfig(env());
		const c = sessionConfig({ ...base, directListen: "0.0.0.0:9000" }, { id: "beta", token: "tok-beta-0002", quota: { boxes: 2 } });
		expect(c.orgDir).toBe(join(dir, "orgs", "beta"));
		expect(c.homeRoot).toBe(join(dir, "orgs", "beta", "home"));
		expect(c).toMatchObject({ orgId: "beta", token: "tok-beta-0002", secondary: true, directListen: null, quota: { boxes: 2 } });
		expect(c.dataDir).toBe(base.dataDir);
	});

	it("opens a session for an added org in a running process, keeps the orgs apart, and closes it on removal", async () => {
		const base = loadConfig(env());
		const primary = new Runner(base, { loginTimeScale: 0.02 });
		const sessions = new OrgSessions(primary, base, { apiUrl: "http://127.0.0.1:9", runner: () => ({ loginTimeScale: 0.02 }) });
		try {
			expect((await sessions.sync()).opened).toEqual([]);
			addOrg(dir, "beta", "tok-beta-0002");
			expect((await sessions.sync()).opened).toEqual(["beta"]);
			const beta = sessions.sessions.get("beta")!;
			expect(beta.vault).not.toBe(primary.vault);
			expect(existsSync(join(dir, "orgs", "beta", "state"))).toBe(true);

			await provision(primary, "ws_a", "org_a");
			await provision(beta, "ws_b", "org_b");
			expect(sessions.owner("ws_a")).toBe("default");
			expect(sessions.owner("ws_b")).toBe("beta");
			// A workspace of one org does not exist in the other session.
			expect(primary.accounts.lookup("ws_b")).toBeNull();
			expect(beta.accounts.lookup("ws_a")).toBeNull();
			expect(() => beta.account("ws_a")).toThrow(/not on this computer/);
			expect(beta.account("ws_b").home.startsWith(join(dir, "orgs", "beta"))).toBe(true);

			removeOrg(dir, "beta");
			expect((await sessions.sync()).closed).toEqual(["beta"]);
			expect(sessions.ids).toEqual([]);
			// Data stays.
			expect(existsSync(join(dir, "orgs", "beta", "state"))).toBe(true);
		} finally {
			await sessions.stop();
			await primary.stop();
		}
	});

	it("does not open a session saved as failed again until its token changes", async () => {
		const base = loadConfig(env());
		const primary = new Runner(base, { loginTimeScale: 0.02 });
		const sessions = new OrgSessions(primary, base, { apiUrl: "http://127.0.0.1:9", runner: () => ({ loginTimeScale: 0.02 }) });
		try {
			addOrg(dir, "beta", "tok-beta-0002");
			updatePersistedConfig(dir, { orgs: listOrgs(dir).map((o) => ({ ...o, failed: { reason: "the API rejected this runner's token", at: new Date().toISOString(), token: tokenHash(o.token), owner: null } })) });
			expect((await sessions.sync()).opened).toEqual([]);
			expect((await sessions.sync()).opened).toEqual([]);
			const plan = planAddOrg(loadPersistedConfig(dir), "beta", "tok-beta-0003", { next: { ok: true, runnerId: "rnr_new" }, previous: { ok: false, refused: true, reason: "gone" } });
			applyAddOrg(dir, "beta", "tok-beta-0003", plan);
			expect(listOrgs(dir)[0]!.failed).toBeUndefined();
			expect((await sessions.sync()).opened).toEqual(["beta"]);
			expect(sessions.status().map((s) => s.id)).toEqual(["beta"]);
		} finally {
			await sessions.stop();
			await primary.stop();
		}
	});
});

describe("an org saved as failed (stillFailed)", () => {
	it("stays closed for a refused token, and opens again after a handshake that broke (4001)", () => {
		const dir = tempDir("org-failed-");
		updatePersistedConfig(dir, { token: "tok-primary" });
		addOrg(dir, "org_a", "tok-a");
		const failed = (reason: string) => ({ ...listOrgs(dir)[0]!, failed: { reason, at: "2026-12-15T00:05:37Z", token: tokenHash("tok-a"), owner: null } });
		expect(stillFailed(dir, failed("the API rejected this runner's token"))).toBe(true);
		expect(stillFailed(dir, failed("the API refused the connection (4001 expected proof)"))).toBe(false);
	});
});
