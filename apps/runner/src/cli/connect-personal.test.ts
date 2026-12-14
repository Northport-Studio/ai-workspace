import { beforeEach, describe, expect, it } from "bun:test";
import { tempDir } from "@yard/shared/testing";
import type { TokenCheck } from "../config-command.ts";
import { addOrg, listOrgs, PRIMARY_ORG } from "../orgs.ts";
import { loadPersistedConfig, tokenHash, updatePersistedConfig } from "../persist.ts";
import { localIdFor, type Registration, saveConnections } from "./connect.ts";
import { addConnectedOrgs } from "./orgs.ts";

let dir = "";
beforeEach(() => {
	dir = tempDir("connect-personal-");
	updatePersistedConfig(dir, { token: "tok-primary" });
});

const personal = (runnerId: string, token: string): Registration => ({ runnerId, name: runnerId, scope: "personal", orgId: null, orgSlug: null, orgName: null, token });
const org = (runnerId: string, orgId: string, token: string): Registration => ({ runnerId, name: runnerId, scope: "org", orgId, orgSlug: orgId, orgName: orgId, token });
const connection = (runnerId: string, local: string, scope: "personal" | "org" = "personal") => ({ runnerId, name: runnerId, scope, orgId: null, orgSlug: null, orgName: null, local, at: "2026-12-01T00:00:00Z" });

/** The API's answer per token: refused for runners that were removed in Yard. */
const checks =
	(answers: Record<string, TokenCheck>) =>
	async (_api: string, token: string): Promise<TokenCheck> =>
		answers[token] ?? { ok: false, refused: true, reason: "unknown token" };

describe("localIdFor: the personal runner keeps its place on this computer", () => {
	it("gives an organization's runner its org id", () => {
		expect(localIdFor(org("rnr_new", "org_a", "t"), { orgs: ["rnr_old"], primary: true })).toBe("org_a");
	});

	it("reuses the namespace a saved personal connection names, while it is still served", () => {
		const connections = [connection("rnr_old", "rnr_old")];
		expect(localIdFor(personal("rnr_new", "t"), { connections, orgs: ["rnr_old"], primary: true })).toBe("rnr_old");
		expect(localIdFor(personal("rnr_new", "t"), { connections, orgs: [], primary: true })).toBe("rnr_new");
	});

	it("reuses the primary when the personal runner is this computer's own", () => {
		const connections = [connection("rnr_old", PRIMARY_ORG)];
		expect(localIdFor(personal("rnr_new", "t"), { connections, orgs: ["org_a"], primary: true })).toBe(PRIMARY_ORG);
		// No primary running (a computer set up again): not the primary.
		expect(localIdFor(personal("rnr_new", "t"), { connections, orgs: [], primary: false })).toBe("rnr_new");
	});

	it("falls back to a personal namespace left by earlier connects, then to the new runner's id", () => {
		expect(localIdFor(personal("rnr_new", "t"), { orgs: ["org_a", "rnr_old"], primary: true })).toBe("rnr_old");
		expect(localIdFor(personal("rnr_new", "t"), { orgs: ["org_a"], primary: true })).toBe("rnr_new");
	});
});

describe("yard connect again with the personal runner (addConnectedOrgs)", () => {
	it("updates the personal runner's org entry instead of adding another rnr_… org", async () => {
		addOrg(dir, "rnr_old", "tok-old");
		saveConnections(dir, [connection("rnr_old", "rnr_old")]);

		const done = await addConnectedOrgs(dir, "https://api.test", [personal("rnr_new", "tok-new")], checks({ "tok-new": { ok: true, runnerId: "rnr_new" } }));

		expect(done.map((d) => [d.local, d.updated, d.error ?? null])).toEqual([["rnr_old", true, null]]);
		expect(listOrgs(dir).map((o) => o.id)).toEqual(["rnr_old"]);
		expect(listOrgs(dir)[0]?.token).toBe("tok-new");
		expect(listOrgs(dir)[0]?.replacedTokens).toContain(tokenHash("tok-old"));
	});

	it("does not pile up over several connects", async () => {
		const answers: Record<string, TokenCheck> = {};
		for (const n of [1, 2, 3]) {
			answers[`tok-${n}`] = { ok: true, runnerId: `rnr_${n}` };
			// The runner of the connect before was removed in Yard: its token is refused.
			if (n > 1) delete answers[`tok-${n - 1}`];
			await addConnectedOrgs(dir, "https://api.test", [personal(`rnr_${n}`, `tok-${n}`)], checks(answers));
		}
		expect(listOrgs(dir).map((o) => [o.id, o.token])).toEqual([["rnr_1", "tok-3"]]);
	});

	it("gives the primary the new token when the personal runner is this computer's own and its runner is gone", async () => {
		addOrg(dir, "org_a", "tok-a");
		saveConnections(dir, [connection("rnr_old", PRIMARY_ORG)]);

		const done = await addConnectedOrgs(dir, "https://api.test", [personal("rnr_new", "tok-new")], checks({ "tok-new": { ok: true, runnerId: "rnr_new" } }));

		expect(done.map((d) => [d.local, d.updated, d.error ?? null])).toEqual([[PRIMARY_ORG, true, null]]);
		expect(listOrgs(dir).map((o) => o.id)).toEqual(["org_a"]);
		const saved = loadPersistedConfig(dir);
		expect(saved?.token).toBe("tok-new");
		expect(saved?.replacedTokens).toContain(tokenHash("tok-primary"));
	});

	it("gives the primary a newer token of the same runner", async () => {
		saveConnections(dir, [connection("rnr_me", PRIMARY_ORG)]);
		const same = { ok: true as const, runnerId: "rnr_me" };
		const done = await addConnectedOrgs(dir, "https://api.test", [personal("rnr_me", "tok-new")], checks({ "tok-new": same, "tok-primary": same }));
		expect(done[0]?.error).toBeUndefined();
		expect(loadPersistedConfig(dir)?.token).toBe("tok-new");
	});

	it("changes nothing for the primary when the new token cannot be checked", async () => {
		saveConnections(dir, [connection("rnr_old", PRIMARY_ORG)]);
		const done = await addConnectedOrgs(dir, "https://api.test", [personal("rnr_new", "tok-new")], async () => ({ ok: false, refused: false, reason: "could not reach https://api.test" }));
		expect(done[0]?.error).toContain("nothing was changed");
		expect(loadPersistedConfig(dir)?.token).toBe("tok-primary");
		expect(listOrgs(dir)).toEqual([]);
	});

	it("still adds the personal runner as an org on a computer that serves no personal runner yet", async () => {
		const done = await addConnectedOrgs(dir, "https://api.test", [personal("rnr_new", "tok-new")], checks({}));
		expect(done.map((d) => [d.local, d.updated])).toEqual([["rnr_new", false]]);
		expect(listOrgs(dir).map((o) => o.id)).toEqual(["rnr_new"]);
	});
});
