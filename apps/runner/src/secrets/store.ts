/**
 * Secrets a private runner keeps for its org (private content mode, docs/security.md → Private mode): agent sign-ins
 * and API keys, and people's GitHub tokens. Yard's API never stores them; it names them by id.
 *
 * Each one is a file under `<dataDir>/secrets/<kind>/<id>` (directories 0700, files 0600), sealed with AES-256-GCM
 * under a key of this runner's own, kept in its config file (also 0600). Copying the files without the config, or the
 * config without the files, gives nothing. Values never reach a log line: `list` names what is stored, never what.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { loadPersistedConfig, updatePersistedConfig, writeFileAtomic } from "../persist.ts";
import { redact } from "../log.ts";

export type SecretKind = "agents" | "github";
const KINDS: SecretKind[] = ["agents", "github"];
/** Ids come from the API (`agt_…`, `usr_…`): never a path. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const VERSION = "v1";

/** A GitHub user's tokens, as the OAuth exchange (or a refresh) gave them. */
export const GithubTokens = z.object({
	accessToken: z.string().min(1),
	refreshToken: z.string().optional(),
	/** ISO times. */
	expiresAt: z.string().optional(),
	refreshExpiresAt: z.string().optional(),
	login: z.string().optional(),
});
export type GithubTokens = z.infer<typeof GithubTokens>;

/** sha256 of a bundle as the API computes it (`bundleDigest`): the only thing about a kept bundle the API learns. */
export const secretDigest = (value: string) => createHash("sha256").update(value).digest("hex");

export class SecretStore {
	private key: Buffer | null = null;

	constructor(private readonly dataDir: string) {}

	get root(): string {
		return join(this.dataDir, "secrets");
	}

	/** The sealing key, made on first use and saved in the runner's config file. */
	private sealKey(): Buffer {
		if (this.key) return this.key;
		const saved = loadPersistedConfig(this.dataDir)?.secretKey;
		if (saved) this.key = Buffer.from(saved, "base64");
		else {
			this.key = randomBytes(32);
			updatePersistedConfig(this.dataDir, { secretKey: this.key.toString("base64") });
		}
		return this.key;
	}

	private file(kind: SecretKind, id: string): string {
		if (!KINDS.includes(kind) || !SAFE_ID.test(id)) throw new Error("invalid secret id");
		return join(this.root, kind, id);
	}

	put(kind: SecretKind, id: string, value: string): void {
		const file = this.file(kind, id);
		for (const dir of [this.root, join(this.root, kind)]) {
			mkdirSync(dir, { recursive: true, mode: 0o700 });
			chmodSync(dir, 0o700);
		}
		const iv = randomBytes(12);
		const cipher = createCipheriv("aes-256-gcm", this.sealKey(), iv);
		cipher.setAAD(Buffer.from(`${kind}/${id}`));
		const sealed = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
		writeFileAtomic(file, `${VERSION}.${iv.toString("base64")}.${cipher.getAuthTag().toString("base64")}.${sealed.toString("base64")}\n`, 0o600);
	}

	/** The value, or null when there is none (or it was sealed under another key). */
	get(kind: SecretKind, id: string): string | null {
		const file = this.file(kind, id);
		if (!existsSync(file)) return null;
		try {
			const [version, iv, tag, sealed] = readFileSync(file, "utf8").trim().split(".");
			if (version !== VERSION || !iv || !tag || sealed === undefined) return null;
			const decipher = createDecipheriv("aes-256-gcm", this.sealKey(), Buffer.from(iv, "base64"));
			decipher.setAAD(Buffer.from(`${kind}/${id}`));
			decipher.setAuthTag(Buffer.from(tag, "base64"));
			return Buffer.concat([decipher.update(Buffer.from(sealed, "base64")), decipher.final()]).toString("utf8");
		} catch {
			return null;
		}
	}

	has(kind: SecretKind, id: string): boolean {
		return existsSync(this.file(kind, id));
	}

	delete(kind: SecretKind, id: string): boolean {
		const file = this.file(kind, id);
		const had = existsSync(file);
		rmSync(file, { force: true });
		return had;
	}

	/** What is stored, by name, with its file mode and when it was written: never a value (`yard runner doctor`). */
	list(): { kind: SecretKind; id: string; mode: string; updatedAt: string }[] {
		const out: { kind: SecretKind; id: string; mode: string; updatedAt: string }[] = [];
		for (const kind of KINDS) {
			const dir = join(this.root, kind);
			if (!existsSync(dir)) continue;
			for (const id of readdirSync(dir).sort()) {
				if (!SAFE_ID.test(id)) continue;
				const st = statSync(join(dir, id));
				out.push({ kind, id, mode: (st.mode & 0o777).toString(8).padStart(4, "0"), updatedAt: st.mtime.toISOString() });
			}
		}
		return out;
	}

	// ── GitHub ───────────────────────────────────────────────────────────

	githubTokens(userId: string): GithubTokens | null {
		const raw = this.get("github", userId);
		if (!raw) return null;
		const parsed = GithubTokens.safeParse(JSON.parse(raw));
		if (!parsed.success) return null;
		redact(parsed.data.accessToken, parsed.data.refreshToken);
		return parsed.data;
	}

	putGithubTokens(userId: string, tokens: GithubTokens): void {
		const parsed = GithubTokens.parse(tokens);
		if (parsed.refreshToken) redact(parsed.refreshToken);
		redact(parsed.accessToken);
		this.put("github", userId, JSON.stringify(parsed));
	}
}
