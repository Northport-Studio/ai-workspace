import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import type { Env } from "../env.ts";

/**
 * The 32-byte key that seals secrets at rest: `MASTER_KEY` (base64) when
 * set, otherwise the file at `MASTER_KEY_PATH`. Created on first use in
 * development; in production the file must already exist so a misconfigured
 * deploy cannot silently start with a fresh key and orphan every secret.
 */
export function loadMasterKey(env: Env): Buffer {
	if (env.NODE_ENV === "test") return Buffer.alloc(32, 7);
	if (env.MASTER_KEY) {
		const key = Buffer.from(env.MASTER_KEY.trim(), "base64");
		if (key.length !== 32) throw new Error("MASTER_KEY must be 32 bytes, base64-encoded (head -c 32 /dev/urandom | base64)");
		return key;
	}
	const path = resolve(env.MASTER_KEY_PATH);
	if (existsSync(path)) {
		const raw = readFileSync(path);
		const key = raw.length === 32 ? raw : Buffer.from(raw.toString("utf8").trim(), "base64");
		if (key.length !== 32) throw new Error(`master key at ${path} must be 32 bytes (raw or base64)`);
		return key;
	}
	if (env.NODE_ENV === "production") {
		throw new Error(`MASTER_KEY_PATH (${path}) does not exist. Create a 32-byte key file before starting the API.`);
	}
	// Said loudly: on a host that rebuilds its disk with every deploy this file, and with it every stored
	// sign-in and token, is gone after the next one.
	console.warn(JSON.stringify({ tag: "master_key_created", path, note: "A new master key was written. Keep this file across deploys, or set MASTER_KEY, or every stored secret (agent sign-ins, GitHub tokens, bucket keys) becomes unreadable." }));
	mkdirSync(dirname(path), { recursive: true });
	const key = randomBytes(32);
	writeFileSync(path, key, { mode: 0o600 });
	chmodSync(path, 0o600);
	return key;
}
