import { api, unwrap } from "#lib/api.ts";
import type { components } from "@yard/shared/client";
import { errorText } from "#lib/format/nav.ts";

export type OrgVault = components["schemas"]["OrgVault"];
export type VaultHolder = components["schemas"]["VaultHolder"];
export type VaultCandidate = components["schemas"]["VaultCandidate"];

/**
 * An organization's vault (decision 22): its fingerprint, the runners that hold it and those waiting for an admin.
 * Members see the fingerprint and the holders; admins also approve, revoke and set it up.
 */
export class VaultState {
	data = $state<OrgVault | null>(null);
	loading = $state(false);
	/** The runner an action is running for (or `setup`, `rotate`, `reset`). */
	busy = $state<string | null>(null);
	error = $state<string | null>(null);

	constructor(private readonly orgId: () => string | undefined) {}

	/**
	 * The badge for a runner on the Runners page: it holds the vault (an online one only once it reported opening the
	 * key), has the key but did not open it, waits for a key, waits for approval, or neither.
	 */
	statusOf(runnerId: string): "holder" | "unloaded" | "waiting" | "pending" | null {
		const holder = this.data?.holders.find((h) => h.runnerId === runnerId);
		if (holder) return !holder.ready ? "waiting" : holder.online && !holder.loaded ? "unloaded" : "holder";
		return this.data?.pending.some((p) => p.runnerId === runnerId) ? "pending" : null;
	}

	/** Why sharing the key with a runner, or its opening it, last failed. */
	problemOf(runnerId: string): string | null {
		return this.data?.holders.find((h) => h.runnerId === runnerId)?.error ?? null;
	}

	/** Runners wait for the key, or failed to open it, and no online runner can share it: only a reset helps (or a holder coming back). */
	get stuck(): boolean {
		return !!this.data?.vault && !this.data.reachable && this.data.holders.some((h) => !h.loaded);
	}

	candidate(runnerId: string): VaultCandidate | null {
		return this.data?.pending.find((p) => p.runnerId === runnerId) ?? null;
	}

	async load(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		this.loading = true;
		try {
			this.data = await unwrap(api.GET("/v1/orgs/{org}/vault", { params: { path: { org } } }));
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	async #act(key: string, run: (org: string) => Promise<OrgVault>): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		this.busy = key;
		this.error = null;
		try {
			this.data = await run(org);
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}

	setUp(runnerId?: string): Promise<boolean> {
		return this.#act("setup", (org) => unwrap(api.POST("/v1/orgs/{org}/vault", { params: { path: { org } }, body: runnerId ? { runnerId } : {} })));
	}

	approve(runnerId: string): Promise<boolean> {
		return this.#act(runnerId, (org) => unwrap(api.POST("/v1/orgs/{org}/vault/grants/{runner}", { params: { path: { org, runner: runnerId } } })));
	}

	/** A new vault key, every secret sealed again for it: after revoking a runner that may still know the old one. */
	rotate(): Promise<boolean> {
		return this.#act("rotate", (org) => unwrap(api.POST("/v1/orgs/{org}/vault/rotate", { params: { path: { org } } })));
	}

	/** A new vault when no online runner can share the key: approved runners get it, secrets sealed to the old one are gone. */
	reset(): Promise<boolean> {
		return this.#act("reset", (org) => unwrap(api.POST("/v1/orgs/{org}/vault/reset", { params: { path: { org } }, body: {} })));
	}

	revoke(runnerId: string): Promise<boolean> {
		return this.#act(runnerId, (org) => unwrap(api.DELETE("/v1/orgs/{org}/vault/grants/{runner}", { params: { path: { org, runner: runnerId } } })));
	}
}
