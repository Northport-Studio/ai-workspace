import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import type { Env } from "../env.ts";

/**
 * The 32-byte key that seals secrets at rest. Created on first use in
 * development; in production the file must already exist so a misconfigured
 * deploy cannot silently start with a fresh key and orphan every secret.
 */
export function loadMasterKey(env: Env): Buffer {
	if (env.NODE_ENV === "test") return Buffer.alloc(32, 7);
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
	mkdirSync(dirname(path), { recursive: true });
	const key = randomBytes(32);
	writeFileSync(path, key, { mode: 0o600 });
	chmodSync(path, 0o600);
	return key;
}
