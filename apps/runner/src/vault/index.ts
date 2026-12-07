/**
 * The org vaults this runner holds (decision 22). Vault private keys arrive wrapped for this runner's encryption key
 * (`vault.load`), are unwrapped into this process's memory and stay there: never written to disk unwrapped, never
 * handed to a box, never logged. Everything that needs a customer secret opens it here, just before the call that
 * uses it.
 */
import { envelopeVaultId, fingerprint, generateKeyPair, open, seal, sealedAad, unwrapKey, type VaultPrivate, VaultError, verifyEncryptionKey, wrapKey } from "@yard/shared/vault";
import { redactEvidence } from "@yard/shared/status";
import { presign } from "@yard/shared/s3";
import { secureFetch } from "@yard/monitors";
import { createHash } from "node:crypto";
import { newId } from "@yard/shared";
import type { SealedBundle, SealTarget } from "@yard/shared/protocol";
import { log } from "../log.ts";
import { RpcError, type RpcRegistry } from "../rpc.ts";
import { type EncryptionKey, loadOrCreateEncryptionKey } from "./keys.ts";

interface Held {
	orgId: string;
	publicKey: string;
	key: VaultPrivate;
}

/** The runner has no access to the vault a secret was sealed for: an org admin approves it on the Runners page. */
export const vaultMissing = (vaultId: string | null) =>
	new RpcError("vault_missing", `This computer has no vault access${vaultId ? ` (${vaultId})` : ""}. An org admin approves it on the Computers page.`);

export class RunnerVault {
	private key: Promise<EncryptionKey> | null = null;
	private readonly held = new Map<string, Held>();

	constructor(
		private readonly dataDir: string,
		private readonly runnerId: () => string | null,
	) {}

	/** This runner's encryption key, made on first use. */
	encryptionKey(): Promise<EncryptionKey> {
		this.key ??= loadOrCreateEncryptionKey(this.dataDir);
		return this.key;
	}

	/** The vault ids held now (for tests and status). */
	get vaultIds(): string[] {
		return [...this.held.keys()];
	}

	holds(vaultId: string): boolean {
		return this.held.has(vaultId);
	}

	/** The vault of an org, when this runner holds it. */
	forOrg(orgId: string): { id: string; publicKey: string } | null {
		for (const [id, v] of this.held) if (v.orgId === orgId) return { id, publicKey: v.publicKey };
		return null;
	}

	/** Opens a sealed secret with the vault it names. Throws `vault_missing` when that vault is not held here. */
	async open(envelope: string, aad: string): Promise<string> {
		const vaultId = envelopeVaultId(envelope);
		const held = vaultId ? this.held.get(vaultId) : undefined;
		if (!held) throw vaultMissing(vaultId);
		try {
			return await open(held.key, envelope, aad);
		} catch (err) {
			// Never the value or the envelope: only which row did not open.
			log.warn("vault_open_failed", { vaultId, aad, error: err instanceof VaultError ? err.code : "error" });
			throw new RpcError("vault_open_failed", "A sealed secret did not open: it was sealed for another row or vault, or changed.");
		}
	}

	/** Opens every sealed value of a record (a monitor's secret variables), by name. */
	async openAll(values: Record<string, { sealed: string; aad: string }> | undefined): Promise<Record<string, string>> {
		const out: Record<string, string> = {};
		for (const [name, v] of Object.entries(values ?? {})) out[name] = await this.open(v.sealed, v.aad);
		return out;
	}

	/** Opens a value that may be sealed or (from an API older than the vault) plain. */
	async openMaybe(value: { sealed?: string | null; plain?: string | null }, aad: string): Promise<string | null> {
		if (value.sealed) return this.open(value.sealed, aad);
		return value.plain ?? null;
	}

	/** Seals for the org's vault (a secret made on this runner: a box CLI write, a sign-in bundle, a generated password). */
	async seal(orgId: string, plaintext: string, aad: string): Promise<string> {
		const vault = this.forOrg(orgId);
		if (!vault) throw vaultMissing(null);
		return seal(vault, plaintext, aad);
	}

	/** Seals for a vault by id (the API names it). */
	async sealFor(vaultId: string, plaintext: string, aad: string): Promise<string> {
		const held = this.held.get(vaultId);
		if (!held) throw vaultMissing(vaultId);
		return seal({ id: vaultId, publicKey: held.publicKey }, plaintext, aad);
	}

	/**
	 * Seals a person's secret (an agent sign-in) for each vault the API named, with the plaintext's digest: the runner
	 * needs only their public keys. Each copy gets its own id, bound into its AAD.
	 */
	async sealBundle(targets: SealTarget[], plaintext: string): Promise<SealedBundle> {
		const copies = [];
		for (const t of targets) {
			const id = newId("sec");
			copies.push({ vaultId: t.vaultId, id, sealed: await seal({ id: t.vaultId, publicKey: t.publicKey }, plaintext, sealedAad(t.scope, t.ownerId, id)) });
		}
		return { digest: createHash("sha256").update(plaintext).digest("hex"), copies };
	}

	/** The private key of a held vault (rotation re-seals with it). */
	privateKey(vaultId: string): VaultPrivate {
		const held = this.held.get(vaultId);
		if (!held) throw vaultMissing(vaultId);
		return held.key;
	}

	private ownId(): string {
		const id = this.runnerId();
		if (!id) throw new RpcError("link_closed", "not connected");
		return id;
	}

	register(registry: RpcRegistry): void {
		registry.method("vault.load", async ({ vaults }) => {
			const own = await this.encryptionKey();
			const runnerId = this.ownId();
			const loaded: string[] = [];
			const failed: { id: string; error: string }[] = [];
			const next = new Map<string, Held>();
			for (const v of vaults) {
				try {
					next.set(v.id, { orgId: v.orgId, publicKey: v.publicKey, key: await unwrapKey({ id: runnerId, privateKey: own.privateKey }, v.id, v.wrapped) });
					loaded.push(v.id);
				} catch (err) {
					failed.push({ id: v.id, error: err instanceof VaultError ? err.code : "error" });
				}
			}
			this.held.clear();
			for (const [id, v] of next) this.held.set(id, v);
			if (failed.length) log.warn("vault_load_failed", { failed });
			// The fingerprints are what org settings show: an admin can compare them with this line.
			log.info("vault_loaded", { vaults: await Promise.all([...next].map(async ([id, v]) => ({ id, orgId: v.orgId, fingerprint: await fingerprint(v.publicKey) }))) });
			return { loaded, failed };
		});

		registry.method("vault.create", async ({ vaultId, orgId }) => {
			const own = await this.encryptionKey();
			const runnerId = this.ownId();
			const pair = await generateKeyPair();
			const key = { id: vaultId, privateKey: pair.privateKey };
			const wrapped = await wrapKey({ id: runnerId, publicKey: own.publicKey }, key);
			this.held.set(vaultId, { orgId, publicKey: pair.publicKey, key });
			log.info("vault_created", { vaultId, orgId });
			return { publicKey: pair.publicKey, wrapped };
		});

		registry.method("vault.rotate", async ({ from, vaultId, orgId, envelopes }) => {
			const old = this.held.get(from);
			if (!old || old.orgId !== orgId) throw vaultMissing(from);
			const own = await this.encryptionKey();
			const runnerId = this.ownId();
			const pair = await generateKeyPair();
			const next = { id: vaultId, publicKey: pair.publicKey };
			const resealed: { id: string; sealed: string }[] = [];
			for (const e of envelopes) {
				// Only envelopes of the vault being rotated, each under the AAD of its own row.
				if (envelopeVaultId(e.sealed) !== from) throw new RpcError("invalid_params", `${e.id} was not sealed for ${from}`);
				resealed.push({ id: e.id, sealed: await seal(next, await this.open(e.sealed, e.aad), e.aad) });
			}
			const key = { id: vaultId, privateKey: pair.privateKey };
			const wrapped = await wrapKey({ id: runnerId, publicKey: own.publicKey }, key);
			this.held.set(vaultId, { orgId, publicKey: pair.publicKey, key });
			log.info("vault_rotated", { from, vaultId, orgId, envelopes: resealed.length });
			return { publicKey: pair.publicKey, wrapped, envelopes: resealed };
		});

		registry.method("vault.redact", async ({ values, evidence }) => {
			const known: string[] = [];
			for (const v of values) known.push(await this.open(v.sealed, v.aad));
			return { evidence: redactEvidence(evidence, known) };
		});

		registry.method("vault.generateDbCredentials", async ({ vaultId, orgId, id, user, database }) => {
			const held = this.held.get(vaultId);
			if (!held || held.orgId !== orgId) throw vaultMissing(vaultId);
			const password = Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString("base64url");
			return { sealed: await seal({ id: vaultId, publicKey: held.publicKey }, JSON.stringify({ user, password, database }), sealedAad("org", orgId, id)) };
		});

		registry.method("vault.reseal", async ({ from, to, id }) => {
			// Only a person's own secret moves between their organizations' vaults, and only to the same person.
			if (to.scope !== "user" || !from.aad.startsWith(`secret:user:${to.ownerId}:sealed:`)) throw new RpcError("invalid_params", "only a person's own secret is sealed again for another of their vaults");
			const plaintext = await this.open(from.sealed, from.aad);
			return { sealed: await seal({ id: to.vaultId, publicKey: to.publicKey }, plaintext, sealedAad("user", to.ownerId, id)) };
		});

		registry.method("storage.presign", async ({ bucket, secret, requests }) => {
			const secretAccessKey = await this.open(secret.sealed, secret.aad);
			return { urls: requests.map((r) => presign({ ...bucket, secretAccessKey }, r)) };
		});

		registry.method("alert.post", async ({ url: sealedUrl, host, payload, timeoutMs }) => {
			const url = await this.open(sealedUrl.sealed, sealedUrl.aad);
			let parsed: URL;
			try {
				parsed = new URL(url);
			} catch {
				return { ok: false, status: null, error: "the stored webhook is not a URL" };
			}
			// The channel's label must not lie about where alerts go, and they go over https only.
			if (parsed.protocol !== "https:" || parsed.host.toLowerCase() !== host.toLowerCase()) return { ok: false, status: null, error: "the stored webhook does not point at the host this channel shows" };
			try {
				// Public addresses only: never the network this runner sits in.
				const res = await secureFetch(url, { method: "POST", headers: { "content-type": "application/json", "user-agent": "Yard-Monitors/1.0" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(timeoutMs) }, { allowPrivate: false });
				return { ok: res.ok, status: res.status, error: res.ok ? null : `HTTP ${res.status}` };
			} catch (err) {
				// Never the URL: a Slack or Discord webhook URL is the credential.
				return { ok: false, status: null, error: (err instanceof Error ? err.message : String(err)).split(url).join("[webhook]").slice(0, 300) };
			}
		});

		registry.method("integration.mistral", async ({ key: sealedKey, op, audio, mimeType }) => {
			const key = await this.open(sealedKey.sealed, sealedKey.aad);
			const base = process.env.YARD_MISTRAL_API_URL || "https://api.mistral.ai";
			try {
				if (op === "verify") {
					const res = await fetch(`${base}/v1/models`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(30_000) });
					return { status: res.status, error: res.ok ? null : `HTTP ${res.status}` };
				}
				const type = (mimeType ?? "audio/webm").split(";")[0]!.trim() || "audio/webm";
				const ext: Record<string, string> = { "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav" };
				const form = new FormData();
				form.append("file", new Blob([Buffer.from(audio ?? "", "base64")], { type }), `speech.${ext[type] ?? "webm"}`);
				form.append("model", "voxtral-mini-latest");
				const res = await fetch(`${base}/v1/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(60_000) });
				if (!res.ok) return { status: res.status, error: `HTTP ${res.status}` };
				return { status: res.status, text: (((await res.json()) as { text?: string }).text ?? "").trim(), error: null };
			} catch (err) {
				return { status: null, error: (err instanceof Error ? err.message : String(err)).split(key).join("[key]").slice(0, 300) };
			}
		});

		registry.method("vault.grant", async ({ vaultId, target }) => {
			const held = this.held.get(vaultId);
			if (!held) throw vaultMissing(vaultId);
			// The target's encryption key must be vouched for by its own device key, not only by the API's word.
			if (!(await verifyEncryptionKey(target.devicePublicKey, target.encryptionPublicKey, target.signature))) {
				throw new RpcError("vault_target_unverified", "The computer's encryption key is not signed by its device key.");
			}
			const wrapped = await wrapKey({ id: target.runnerId, publicKey: target.encryptionPublicKey }, held.key);
			log.info("vault_granted", { vaultId, to: target.runnerId });
			return { wrapped };
		});
	}
}
