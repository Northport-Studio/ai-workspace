import { describe, expect, test } from "bun:test";
import * as vault from "./index.ts";
import { runVaultTestVector, VAULT_TEST_VECTOR } from "./vector.ts";
import { SealedEnvelope } from "../contract/vault.ts";

const AAD = "secret:org:org_aaaaaaaaaaaaaaaaaaaaaaaaaa:monitor-env:mvar_1";

async function newVault() {
	const pair = await vault.generateKeyPair();
	return { id: "vlt_aaaaaaaaaaaaaaaaaaaaaaaaaa", ...pair };
}

describe("vault", () => {
	test("seal → open round trip, fresh randomness every time", async () => {
		const v = await newVault();
		const a = await vault.seal(v, "s3cr3t ✓", AAD);
		const b = await vault.seal(v, "s3cr3t ✓", AAD);
		expect(a).not.toBe(b);
		expect(a.startsWith(`yv1.${v.id}.`)).toBe(true);
		expect(await vault.open(v, a, AAD)).toBe("s3cr3t ✓");
		expect(vault.envelopeVaultId(a)).toBe(v.id);
		expect(SealedEnvelope.safeParse(a).success).toBe(true);
	});

	test("a wrong AAD does not open", async () => {
		const v = await newVault();
		const env = await vault.seal(v, "x", AAD);
		await expect(vault.open(v, env, `${AAD}2`)).rejects.toMatchObject({ code: "open_failed" });
	});

	test("a wrong key does not open", async () => {
		const v = await newVault();
		const other = await newVault();
		const env = await vault.seal(v, "x", AAD);
		await expect(vault.open(other, env, AAD)).rejects.toMatchObject({ code: "open_failed" });
		await expect(vault.open({ ...v, id: "vlt_bbbbbbbbbbbbbbbbbbbbbbbbbb" }, env, AAD)).rejects.toMatchObject({ code: "wrong_vault" });
	});

	test("a changed byte does not open", async () => {
		const v = await newVault();
		const env = await vault.seal(v, "hello world", AAD);
		const parts = env.split(".");
		for (const i of [2, 3, 4]) {
			const bytes = vault.fromBase64Url(parts[i]!);
			bytes[bytes.length - 1]! ^= 1;
			const tampered = [...parts];
			tampered[i] = vault.toBase64Url(bytes);
			await expect(vault.open(v, tampered.join("."), AAD)).rejects.toBeInstanceOf(vault.VaultError);
		}
		// The vault id is bound too: an envelope relabelled for another vault does not open with that vault's key.
		await expect(vault.open({ ...v, id: "vlt_bbbbbbbbbbbbbbbbbbbbbbbbbb" }, env.replace(v.id, "vlt_bbbbbbbbbbbbbbbbbbbbbbbbbb"), AAD)).rejects.toMatchObject({ code: "open_failed" });
	});

	test("malformed envelopes are refused", async () => {
		const v = await newVault();
		for (const bad of ["", "plain", "yv1.a.b.c.d", "yv2.vlt_aaaaaaaaaaaaaaaaaaaaaaaaaa.x.y.z"]) {
			await expect(vault.open(v, bad, AAD)).rejects.toMatchObject({ code: "malformed" });
			expect(SealedEnvelope.safeParse(bad).success).toBe(false);
		}
	});

	test("wrapKey / unwrapKey hand a vault key to one runner only", async () => {
		const v = await newVault();
		const runner = { id: "rnr_aaaaaaaaaaaaaaaaaaaaaaaaaa", ...(await vault.generateKeyPair()) };
		const other = { id: "rnr_bbbbbbbbbbbbbbbbbbbbbbbbbb", ...(await vault.generateKeyPair()) };
		const wrapped = await vault.wrapKey(runner, v);
		const unwrapped = await vault.unwrapKey(runner, v.id, wrapped);
		const env = await vault.seal(v, "agent key", AAD);
		expect(await vault.open(unwrapped, env, AAD)).toBe("agent key");
		await expect(vault.unwrapKey({ ...other, id: runner.id }, v.id, wrapped)).rejects.toBeInstanceOf(vault.VaultError);
		await expect(vault.unwrapKey(runner, "vlt_bbbbbbbbbbbbbbbbbbbbbbbbbb", wrapped)).rejects.toBeInstanceOf(vault.VaultError);
		// A sealed secret is not a wrapped key and the other way round.
		await expect(vault.open(v, wrapped, AAD)).rejects.toMatchObject({ code: "malformed" });
	});

	test("fingerprints are stable and short", async () => {
		const fp = await vault.fingerprint(VAULT_TEST_VECTOR.recipientPublic);
		expect(fp).toMatch(/^[0-9a-z]{4}(-[0-9a-z]{4}){4}$/);
		expect(await vault.fingerprint(VAULT_TEST_VECTOR.recipientPublic)).toBe(fp);
	});

	test("encryption keys are vouched for by the device key", async () => {
		const device = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
		const devicePublic = Buffer.from(await crypto.subtle.exportKey("raw", device.publicKey)).toString("base64");
		const enc = await vault.generateKeyPair();
		const sig = Buffer.from(await crypto.subtle.sign({ name: "Ed25519" }, device.privateKey, new TextEncoder().encode(vault.encryptionKeyMessage(enc.publicKey)))).toString("base64");
		expect(await vault.verifyEncryptionKey(devicePublic, enc.publicKey, sig)).toBe(true);
		const other = await vault.generateKeyPair();
		expect(await vault.verifyEncryptionKey(devicePublic, other.publicKey, sig)).toBe(false);
	});

	test("the fixed test vector (also checked in Chromium by e2e/vault-vector.test.ts)", async () => {
		const out = await runVaultTestVector(vault);
		expect(out.recipientPublic).toBe(VAULT_TEST_VECTOR.recipientPublic);
		expect(out.envelope).toBe(VAULT_TEST_VECTOR.envelope);
		expect(out.opened).toBe(VAULT_TEST_VECTOR.plaintext);
	});
});
