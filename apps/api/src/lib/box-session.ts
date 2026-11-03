import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** Who a `yard` command in a box acts for: one person, in one workspace (and project), for one turn or terminal. */
export interface BoxSessionClaims {
	userId: string;
	workspaceId: string;
	container: string | null;
	kind: "turn" | "terminal";
	/** The turn or terminal it was handed to. */
	ref: string;
	/** Expiry, in seconds since the epoch. */
	exp: number;
}

/**
 * Box sessions: what the `yard` command in a box proves itself with. A session
 * is signed with a key derived from the master key, so any API process can
 * check it and nothing is stored. It is only ever accepted through `box.call`
 * from the runner that hosts its workspace (`lib/box-cli.ts`): read off a box,
 * it is no use anywhere else, and it expires.
 */
export class BoxSessions {
	private readonly key: Buffer;

	constructor(masterKey: Buffer) {
		this.key = createHash("sha256").update("yard box session v1:").update(masterKey).digest();
	}

	issue(input: Omit<BoxSessionClaims, "exp"> & { ttlMs: number }): string {
		const { ttlMs, ...rest } = input;
		const claims: BoxSessionClaims = { ...rest, exp: Math.floor((Date.now() + ttlMs) / 1000) };
		const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
		return `${body}.${this.sign(body)}`;
	}

	/** The claims of a session that is genuine and has not expired, else null. */
	verify(token: string): BoxSessionClaims | null {
		const claims = this.read(token);
		return claims && claims.exp * 1000 >= Date.now() ? claims : null;
	}

	/** Nonces of proofs taken (`fromProof`), with when they may be forgotten. */
	private readonly nonces = new Map<string, number>();

	/**
	 * The session a request file proved it holds (`BoxCliProof`), or null: `claims` is its public half, the MAC is keyed
	 * with its signature over `<nonce>\n<digest>`. A nonce counts once, and only within `PROOF_MAX_AGE_MS` of the time it
	 * starts with, so a proof read off a box cannot be used again. Not checked here: whether the session has expired.
	 */
	fromProof(proof: { claims: string; nonce: string; mac: string; digest: string }, now = Date.now()): string | null {
		const at = Number(proof.nonce.split("-")[0]);
		if (!Number.isFinite(at) || Math.abs(now - at) > PROOF_MAX_AGE_MS) return null;
		const signature = this.sign(proof.claims);
		const want = createHmac("sha256", signature).update(`${proof.nonce}\n${proof.digest}`).digest();
		const got = Buffer.from(proof.mac, "hex");
		if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
		for (const [nonce, until] of this.nonces) if (until < now) this.nonces.delete(nonce);
		if (this.nonces.has(proof.nonce)) return null;
		this.nonces.set(proof.nonce, at + PROOF_MAX_AGE_MS);
		return `${proof.claims}.${signature}`;
	}

	/** The claims of a genuine session past its expiry but within `BOX_SESSION_TURN_MAX`: a long turn may still hold it. */
	lapsed(token: string): BoxSessionClaims | null {
		const claims = this.read(token);
		if (!claims || claims.kind !== "turn" || claims.exp * 1000 >= Date.now()) return null;
		return claims.exp * 1000 + BOX_SESSION_TURN_MAX >= Date.now() ? claims : null;
	}

	private read(token: string): BoxSessionClaims | null {
		const [body, signature, extra] = token.split(".");
		if (!body || !signature || extra !== undefined) return null;
		const want = Buffer.from(this.sign(body), "hex");
		const got = Buffer.from(signature, "hex");
		if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
		let claims: BoxSessionClaims;
		try {
			claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as BoxSessionClaims;
		} catch {
			return null;
		}
		if (typeof claims.exp !== "number") return null;
		if (typeof claims.userId !== "string" || typeof claims.workspaceId !== "string") return null;
		return claims;
	}

	private sign(body: string): string {
		return createHmac("sha256", this.key).update(body).digest("hex");
	}
}

/** How far a proof's nonce may be from now (`BoxSessions.fromProof`). */
export const PROOF_MAX_AGE_MS = 10 * 60_000;

/** How long a turn's and a terminal's sessions last. */
export const BOX_SESSION_TTL = { turn: 6 * 3600_000, terminal: 12 * 3600_000 } as const;

/** How long past its expiry a turn's session keeps working while that turn still runs: a stuck chat row does not hold it open for ever. */
export const BOX_SESSION_TURN_MAX = 7 * 24 * 3600_000;
