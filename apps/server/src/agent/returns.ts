import type { SealedBundle } from "@yard/shared/protocol";
import { log } from "../log.ts";
import { type ApiChannel, RpcError } from "../rpc.ts";

/** How a refreshed credential bundle fared. `unavailable`: not delivered yet (no link, or an API without `agent.credentials`). */
export type ReturnResult = "saved" | "stale" | "unavailable";

/** A refreshed sign-in is worth keeping for a while: the next turn fails without it. */
const KEEP_MS = 60 * 60_000;

interface Waiting {
	accountId: string;
	turnId?: string;
	from: string;
	bundle: string;
	until: number;
}

/**
 * Hands tokens an agent CLI refreshed back to the API, for the account they
 * belong to. Many providers' refresh tokens work once: a refreshed bundle that
 * never reaches the API leaves it holding a spent token, and the next turn
 * finds the account signed out. So a bundle that cannot be delivered (the
 * link is down: the laptop slept, the API restarted) waits here, in memory
 * only, and goes out when the link is back.
 */
export class CredentialReturns {
	private readonly waiting = new Map<string, Waiting>();

	/**
	 * `seal`: the account's sign-in sealed for its vaults (decision 22), or null when it goes as it is (an account
	 * from before the vault). The bundle waits here unsealed, in memory only.
	 */
	constructor(
		private readonly api: () => ApiChannel,
		private readonly seal: (accountId: string, bundle: string) => Promise<SealedBundle | null> = async () => null,
	) {}

	async deliver(accountId: string, from: string, bundle: string, turnId?: string): Promise<ReturnResult> {
		try {
			const sealed = await this.seal(accountId, bundle);
			const { saved } = await this.api().call("agent.credentials", sealed ? { accountId, turnId, from, sealed } : { accountId, turnId, from, bundle });
			return saved ? "saved" : "stale";
		} catch (err) {
			const code = err instanceof RpcError ? err.code : "";
			// An API from before `agent.credentials`: only the turn's stream can carry the bundle.
			if (code === "unknown_method") return "unavailable";
			// The API refused it for good (an account that is gone): nothing to retry.
			if (code !== "link_closed" && code !== "timeout" && code !== "internal") {
				log.warn("credentials_return_refused", { code });
				return "stale";
			}
			// A newer bundle of the same turn replaces the one waiting: it follows the same stored bundle (`from`).
			const key = `${accountId}:${turnId ?? from}`;
			this.waiting.set(key, { accountId, turnId, from: this.waiting.get(key)?.from ?? from, bundle, until: Date.now() + KEEP_MS });
			log.info("credentials_return_waiting", { note: "refreshed agent tokens wait for the link to come back" });
			return "unavailable";
		}
	}

	/** The link is back: whatever waits goes out. */
	flush(): void {
		const now = Date.now();
		for (const [key, w] of [...this.waiting]) {
			this.waiting.delete(key);
			if (w.until < now) continue;
			void this.deliver(w.accountId, w.from, w.bundle, w.turnId).then((result) => {
				if (result !== "unavailable") log.info("credentials_returned", { result });
			});
		}
	}

	get pending(): number {
		return this.waiting.size;
	}
}
