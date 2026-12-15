import { beforeEach, describe, expect, it } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "@yard/shared/testing";
import type { TokenCheck } from "../config-command.ts";
import { addOrg, listOrgs, orgNamespace } from "../orgs.ts";
import { tokenHash, updatePersistedConfig } from "../persist.ts";
import type { Registration } from "./connect.ts";
import { addConnectedOrgs } from "./orgs.ts";

let dir = "";
beforeEach(() => {
	dir = tempDir("connect-orgs-");
	updatePersistedConfig(dir, { token: "tok-primary" });
});

const reg = (runnerId: string, orgId: string | null, token: string): Registration => ({ runnerId, name: runnerId, scope: orgId ? "org" : "personal", orgId, orgSlug: orgId, orgName: orgId, token });

/** The API's answer per token: refused for the old runners that were removed in Yard. */
const checks =
	(answers: Record<string, TokenCheck>) =>
	async (_api: string, token: string): Promise<TokenCheck> =>
		answers[token] ?? { ok: false, refused: true, reason: "unknown token" };

describe("yard connect on a computer that serves orgs already (addConnectedOrgs)", () => {
	it("gives a failed org the new token, keeps its data, and still adds the orgs after it", async () => {
		addOrg(dir, "org_k0pz", "tok-old");
		const orgs = listOrgs(dir);
		updatePersistedConfig(dir, { orgs: orgs.map((o) => ({ ...o, failed: { reason: "the API rejected this runner's token", at: "2026-12-14T08:43:05Z", token: tokenHash("tok-old"), owner: "rnr_old" } })) });
		writeFileSync(join(orgNamespace(dir, "org_k0pz").dir, "project"), "keep me");

		const done = await addConnectedOrgs(dir, "https://api.test", [reg("rnr_personal", null, "tok-personal"), reg("rnr_new", "org_k0pz", "tok-new"), reg("rnr_other", "org_other", "tok-other")], checks({ "tok-new": { ok: true, runnerId: "rnr_new" } }));

		expect(done.map((d) => [d.local, d.updated, d.error ?? null])).toEqual([
			["rnr_personal", false, null],
			["org_k0pz", true, null],
			["org_other", false, null],
		]);
		const entry = listOrgs(dir).find((o) => o.id === "org_k0pz");
		expect(entry?.token).toBe("tok-new");
		expect(entry?.failed).toBeUndefined();
		expect(entry?.replacedTokens).toContain(tokenHash("tok-old"));
		expect(existsSync(join(orgNamespace(dir, "org_k0pz").dir, "project"))).toBe(true);
		expect(listOrgs(dir).map((o) => o.id)).toEqual(["org_k0pz", "rnr_personal", "org_other"]);
	});

	it("reports an org it cannot update and goes on with the rest, changing nothing for it", async () => {
		addOrg(dir, "org_a", "tok-a-old");
		const done = await addConnectedOrgs(dir, "https://api.test", [reg("rnr_a2", "org_a", "tok-a-new"), reg("rnr_b", "org_b", "tok-b")], async () => ({ ok: false, refused: false, reason: "could not reach https://api.test" }));
		expect(done[0]?.error).toContain("nothing was changed");
		expect(done[1]?.error).toBeUndefined();
		expect(listOrgs(dir).find((o) => o.id === "org_a")?.token).toBe("tok-a-old");
		expect(listOrgs(dir).some((o) => o.id === "org_b")).toBe(true);
	});
});

describe("yard connect keeps an org on the computer that still serves it", () => {
	it("keeps the working token, clears the failure, and leaves the new registration unused", async () => {
		addOrg(dir, "org_k0pz", "tok-home");
		const orgs = listOrgs(dir);
		updatePersistedConfig(dir, { orgs: orgs.map((o) => ({ ...o, failed: { reason: "the API refused the connection (4001 expected proof)", at: "2026-12-15T00:05:37Z", token: tokenHash("tok-home"), owner: "rnr_home" } })) });

		const done = await addConnectedOrgs(dir, "https://api.test", [reg("rnr_new", "org_k0pz", "tok-new")], checks({ "tok-new": { ok: true, runnerId: "rnr_new" }, "tok-home": { ok: true, runnerId: "rnr_home" } }));

		expect(done.map((d) => [d.local, d.updated, d.kept ?? null, d.error ?? null])).toEqual([["org_k0pz", false, "rnr_home", null]]);
		const entry = listOrgs(dir).find((o) => o.id === "org_k0pz");
		expect(entry?.token).toBe("tok-home");
		expect(entry?.failed).toBeUndefined();
		expect(entry?.replacedTokens ?? []).not.toContain(tokenHash("tok-home"));
	});
});
