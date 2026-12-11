// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { directProofMessage } from "@yard/shared/protocol";
import { localRunnerProven, proofNonce } from "./local-direct.ts";

const b64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)));

async function runner() {
	const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
	const deviceKey = b64(await crypto.subtle.exportKey("raw", pair.publicKey));
	const asked: string[] = [];
	const serve = (sign: CryptoKey) =>
		(async (input: string) => {
			asked.push(input);
			const nonce = new URL(input).searchParams.get("nonce")!;
			const signature = b64(await crypto.subtle.sign({ name: "Ed25519" }, sign, new TextEncoder().encode(directProofMessage(nonce))));
			return Response.json({ runner: "yard", version: "1", signature });
		}) as unknown as typeof fetch;
	return { pair, deviceKey, asked, serve };
}

describe("local direct proof", () => {
	test("nonces are fresh and in the form the runner accepts", () => {
		const a = proofNonce();
		expect(a).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
		expect(proofNonce()).not.toBe(a);
	});

	test("the runner holding the pinned key is believed", async () => {
		const r = await runner();
		expect(await localRunnerProven("http://127.0.0.1:4100", r.deviceKey, r.serve(r.pair.privateKey))).toBe(true);
		expect(r.asked[0]).toStartWith("http://127.0.0.1:4100/.well-known/yard-runner?nonce=");
	});

	test("another program on the port is not", async () => {
		const r = await runner();
		const other = await runner();
		expect(await localRunnerProven("http://127.0.0.1:4100", r.deviceKey, r.serve(other.pair.privateKey))).toBe(false);
	});

	test("no signature, an error or a non-loopback address is not", async () => {
		const r = await runner();
		const unsigned = (async () => Response.json({ runner: "yard", version: "1" })) as unknown as typeof fetch;
		const down = (async () => {
			throw new Error("refused");
		}) as unknown as typeof fetch;
		expect(await localRunnerProven("http://127.0.0.1:4100", r.deviceKey, unsigned)).toBe(false);
		expect(await localRunnerProven("http://127.0.0.1:4100", r.deviceKey, down)).toBe(false);
		expect(await localRunnerProven("http://runner.example.com", r.deviceKey, r.serve(r.pair.privateKey))).toBe(false);
		expect(r.asked).toHaveLength(0);
	});
});
