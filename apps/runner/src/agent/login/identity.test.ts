import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readLoginIdentity } from "./identity.ts";

const FIXTURES = join(import.meta.dir, "../__fixtures__/identity");

describe("readLoginIdentity", () => {
	test("Claude: the oauthAccount of .claude.json", () => {
		expect(readLoginIdentity("claude", join(FIXTURES, "claude"))).toEqual({ email: "alex@example.com", accountId: "8f1c2b7e-0000-4000-8000-000000000001" });
	});

	test("Codex: the id token's subject and email", () => {
		expect(readLoginIdentity("codex", join(FIXTURES, "codex"))).toEqual({ email: "alex@example.com", accountId: "auth0|user-fixture-1" });
	});

	test("nothing to read, or files that do not say: null", () => {
		const empty = mkdtempSync(join(tmpdir(), "identity-"));
		expect(readLoginIdentity("claude", empty)).toBeNull();
		expect(readLoginIdentity("codex", empty)).toBeNull();
		expect(readLoginIdentity("cursor", join(FIXTURES, "claude"))).toBeNull();
		writeFileSync(join(empty, "auth.json"), JSON.stringify({ tokens: { id_token: "not-a-jwt" } }));
		expect(readLoginIdentity("codex", empty)).toBeNull();
	});
});
