import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestApp, type TestApp } from "../testing/harness.ts";
import { SecretBox, SecretStore } from "./secretbox.ts";

describe("SecretBox", () => {
	const box = new SecretBox(Buffer.alloc(32, 1));

	test("round-trips and uses a fresh nonce each time", () => {
		const a = box.seal("ghs_token", "secret:user:usr_1:github");
		const b = box.seal("ghs_token", "secret:user:usr_1:github");
		expect(a.ciphertext).not.toBe(b.ciphertext);
		expect(box.open(a, "secret:user:usr_1:github")).toBe("ghs_token");
	});

	test("rejects tampering, another owner's context and another key", () => {
		const sealed = box.seal("value", "secret:user:usr_1:github");
		const flipped = Buffer.from(sealed.ciphertext, "base64");
		flipped[0] = flipped[0]! ^ 1;
		expect(() => box.open({ ...sealed, ciphertext: flipped.toString("base64") }, "secret:user:usr_1:github")).toThrow();
		expect(() => box.open(sealed, "secret:user:usr_2:github")).toThrow();
		expect(() => new SecretBox(Buffer.alloc(32, 2)).open(sealed, "secret:user:usr_1:github")).toThrow();
	});
});

describe("SecretStore", () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	test("stores only ciphertext and overwrites in place", async () => {
		await t.deps.secrets.putJson("org", "org_1", "bucket", { key: "AKIA-first" });
		await t.deps.secrets.putJson("org", "org_1", "bucket", { key: "AKIA-second" });
		const rows = await t.deps.db.query.secret.findMany();
		expect(rows).toHaveLength(1);
		expect(JSON.stringify(rows)).not.toContain("AKIA");
		expect(await t.deps.secrets.getJson<{ key: string }>("org", "org_1", "bucket")).toEqual({ key: "AKIA-second" });
		expect(await t.deps.secrets.get("org", "org_2", "bucket")).toBeNull();
		await t.deps.secrets.delete("org", "org_1", "bucket");
		expect(await t.deps.secrets.get("org", "org_1", "bucket")).toBeNull();
	});

	test("a secret sealed with another master key reads as missing, not as a crash", async () => {
		// What a deploy with a fresh key leaves behind: rows this process cannot open.
		await new SecretStore(t.deps.db, new SecretBox(Buffer.alloc(32, 9))).put("user", "usr_1", "agent:acc_1", "old-credentials");
		expect(await t.deps.secrets.get("user", "usr_1", "agent:acc_1")).toBeNull();
		// Storing it again (signing in again) puts it under the current key.
		await t.deps.secrets.put("user", "usr_1", "agent:acc_1", "new-credentials");
		expect(await t.deps.secrets.get("user", "usr_1", "agent:acc_1")).toBe("new-credentials");
	});
});
