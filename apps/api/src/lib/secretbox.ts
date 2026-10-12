import { RequestError } from "@yard/shared";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { secret } from "../db/schema/index.ts";

const KEY_VERSION = 1;

export interface Sealed {
	ciphertext: string;
	nonce: string;
	keyVersion: number;
}

/** AES-256-GCM. `aad` binds the ciphertext to its row so it cannot be moved to another owner. */
export class SecretBox {
	constructor(private readonly key: Buffer) {
		if (key.length !== 32) throw new Error("secret key must be 32 bytes");
	}

	seal(plaintext: string, aad: string): Sealed {
		const nonce = randomBytes(12);
		const cipher = createCipheriv("aes-256-gcm", this.key, nonce);
		cipher.setAAD(Buffer.from(aad));
		const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
		return { ciphertext: body.toString("base64"), nonce: nonce.toString("base64"), keyVersion: KEY_VERSION };
	}

	open(sealed: Pick<Sealed, "ciphertext" | "nonce">, aad: string): string {
		const body = Buffer.from(sealed.ciphertext, "base64");
		const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(sealed.nonce, "base64"));
		decipher.setAAD(Buffer.from(aad));
		decipher.setAuthTag(body.subarray(body.length - 16));
		return Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]).toString("utf8");
	}
}

export type SecretScope = "user" | "org" | "instance";

const aadFor = (scope: SecretScope, ownerId: string, name: string) => `secret:${scope}:${ownerId}:${name}`;

/** Sealed key/value store backed by the `secret` table. */
export class SecretStore {
	constructor(
		private readonly db: Db,
		private readonly box: SecretBox,
	) {}

	/**
	 * With `CUSTOMER_SECRETS_SEALED` (decision 22): the names this store must not hold any more, customer secrets that
	 * live sealed in org vaults. Only Yard's own (two-step material, ticket and CLI keys, personal GitHub tokens) stay.
	 */
	refuse: ((scope: SecretScope, name: string) => boolean) | null = null;

	async put(scope: SecretScope, ownerId: string, name: string, value: string): Promise<string> {
		if (this.refuse?.(scope, name)) throw new RequestError(409, "secret_not_sealed", "Customer secrets are kept only sealed in the organization's vault. Enter it again so it is sealed before it is sent.");
		const sealed = this.box.seal(value, aadFor(scope, ownerId, name));
		const [row] = await this.db
			.insert(secret)
			.values({ scope, ownerId, name, ...sealed })
			.onConflictDoUpdate({ target: [secret.scope, secret.ownerId, secret.name], set: { ...sealed, updatedAt: new Date() } })
			.returning({ id: secret.id });
		return row!.id;
	}

	async get(scope: SecretScope, ownerId: string, name: string): Promise<string | null> {
		const found = await this.read(scope, ownerId, name);
		// Sealed with another master key reads as missing to everything that asks: the person signs in or connects
		// again, which stores it under the current key.
		return found.state === "ok" ? found.value : null;
	}

	/**
	 * Like `get`, but says why there is no value: `missing` (never stored, or deleted) or `unreadable` (sealed with
	 * another master key: it may become readable again once the right key is back).
	 */
	async read(scope: SecretScope, ownerId: string, name: string): Promise<{ state: "ok"; value: string } | { state: "missing" } | { state: "unreadable" }> {
		const [row] = await this.db
			.select()
			.from(secret)
			.where(and(eq(secret.scope, scope), eq(secret.ownerId, ownerId), eq(secret.name, name)));
		if (!row) return { state: "missing" };
		try {
			return { state: "ok", value: this.box.open(row, aadFor(scope, ownerId, name)) };
		} catch {
			// Sealed with another master key (it was replaced or lost in a deploy).
			console.error(JSON.stringify({ tag: "secret_unreadable", scope, name, note: "This secret was sealed with a different master key. Check MASTER_KEY / MASTER_KEY_PATH." }));
			return { state: "unreadable" };
		}
	}

	async getJson<T>(scope: SecretScope, ownerId: string, name: string): Promise<T | null> {
		const raw = await this.get(scope, ownerId, name);
		return raw ? (JSON.parse(raw) as T) : null;
	}

	putJson(scope: SecretScope, ownerId: string, name: string, value: unknown): Promise<string> {
		return this.put(scope, ownerId, name, JSON.stringify(value));
	}

	async delete(scope: SecretScope, ownerId: string, name: string): Promise<void> {
		await this.db.delete(secret).where(and(eq(secret.scope, scope), eq(secret.ownerId, ownerId), eq(secret.name, name)));
	}
}
