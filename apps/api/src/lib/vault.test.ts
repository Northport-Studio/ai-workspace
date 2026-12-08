import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { encryptionKeyMessage, generateKeyPair } from "@yard/shared/vault";
import { eq } from "drizzle-orm";
import { runner } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";

let t: TestApp;
beforeAll(async () => {
	t = await createTestApp();
});
afterAll(() => t.close());

async function device() {
	const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as unknown as CryptoKeyPair;
	const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64");
	const sign = async (message: string) => Buffer.from(await crypto.subtle.sign({ name: "Ed25519" }, pair.privateKey, new TextEncoder().encode(message))).toString("base64");
	return { publicKey, sign };
}

const hello = (devicePublicKey: string, encryptionKey: { publicKey: string; signature: string }) => ({
	type: "hello" as const,
	protocol: 3,
	version: "0.66.0",
	capabilities: { os: "linux", arch: "x64", hostname: "h", cpus: 4, memBytes: 1, docker: null, gpu: [], display: false, driver: "process" as const, posixMode: "off" as const, vault: true },
	device: { publicKey: devicePublicKey, machineIdHash: "0".repeat(64), hostname: "h", os: "linux", arch: "x64" },
	encryptionKey,
});

describe("runner encryption keys", () => {
	test("the API keeps a runner's encryption key only when its pinned device key signed it", async () => {
		const pinned = await device();
		const stranger = await device();
		const [row] = await t.deps.db.insert(runner).values({ scope: "official", name: "keyed-01", tokenHash: "hash-keyed-01", devicePublicKey: pinned.publicKey }).returning();
		const key = await generateKeyPair();
		const stored = async () => (await t.deps.db.select().from(runner).where(eq(runner.id, row!.id)))[0]!.encryptionPublicKey;

		// Signed by another device key: refused, nothing stored.
		expect(await t.deps.vaults.acceptKey(row!, hello(pinned.publicKey, { publicKey: key.publicKey, signature: await stranger.sign(encryptionKeyMessage(key.publicKey)) }))).toBe(false);
		// A hello naming another device than the pinned one: refused even with a matching signature.
		expect(await t.deps.vaults.acceptKey(row!, hello(stranger.publicKey, { publicKey: key.publicKey, signature: await stranger.sign(encryptionKeyMessage(key.publicKey)) }))).toBe(false);
		// The signature over another key: refused.
		const other = await generateKeyPair();
		expect(await t.deps.vaults.acceptKey(row!, hello(pinned.publicKey, { publicKey: key.publicKey, signature: await pinned.sign(encryptionKeyMessage(other.publicKey)) }))).toBe(false);
		expect(await stored()).toBeNull();

		expect(await t.deps.vaults.acceptKey(row!, hello(pinned.publicKey, { publicKey: key.publicKey, signature: await pinned.sign(encryptionKeyMessage(key.publicKey)) }))).toBe(true);
		expect(await stored()).toBe(key.publicKey);
	});
});
