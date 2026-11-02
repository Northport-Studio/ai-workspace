import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type ApiKey = components["schemas"]["ApiKey"];
export type ApiKeyScope = ApiKey["scopes"][number];

/** Whose keys: the signed-in person's, or an organization's (org admins). */
export type ApiKeyOwner = { kind: "user"; canAdmin: boolean } | { kind: "org"; orgId: string };

export const SCOPE_INFO: Record<ApiKeyScope, { label: string; hint: string }> = {
	read: { label: "Read", hint: "List and open organizations, workspaces, files and chats" },
	write: { label: "Write", hint: "Change things: files, canvases, chats, settings the owner may change" },
	runners: { label: "Runners", hint: "Register and manage runners" },
	admin: { label: "Instance admin", hint: "The /admin routes; only for instance admins' personal keys" },
};

export const EXPIRY_OPTIONS = [
	{ value: "30", label: "30 days" },
	{ value: "90", label: "90 days" },
	{ value: "365", label: "1 year" },
	{ value: "never", label: "Never" },
];

export const GRACE_OPTIONS = [
	{ value: "0", label: "Stop the old secret now" },
	{ value: "1", label: "Keep it working for 1 hour" },
	{ value: "24", label: "Keep it working for 24 hours" },
	{ value: "168", label: "Keep it working for 7 days" },
];

/**
 * Account → API keys and Settings → API keys: list, create (the secret shown
 * once), rotate with a grace period, revoke. Created per page.
 */
export class ApiKeysState {
	keys = $state.raw<ApiKey[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);

	/** The create dialog. */
	creating = $state(false);
	name = $state("");
	scopes = $state<ApiKeyScope[]>(["read"]);
	expiry = $state("90");
	role = $state<"admin" | "member">("member");

	rotating = $state.raw<ApiKey | null>(null);
	grace = $state("24");
	revoking = $state.raw<ApiKey | null>(null);

	/** A secret that was just made, until "I saved it". */
	revealed = $state.raw<{ name: string; secret: string; graceUntil: string | null } | null>(null);

	constructor(private readonly owner: () => ApiKeyOwner | null) {}

	get availableScopes(): ApiKeyScope[] {
		const owner = this.owner();
		return owner?.kind === "user" && owner.canAdmin ? ["read", "write", "runners", "admin"] : ["read", "write", "runners"];
	}

	async load(): Promise<void> {
		const owner = this.owner();
		if (!owner) return;
		try {
			const res = owner.kind === "user" ? await unwrap(api.GET("/v1/me/api-keys")) : await unwrap(api.GET("/v1/orgs/{org}/api-keys", { params: { path: { org: owner.orgId } } }));
			this.keys = res.keys;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	openCreate(): void {
		this.creating = true;
		this.name = "";
		this.scopes = ["read"];
		this.expiry = "90";
		this.role = "member";
		this.error = null;
	}

	toggleScope(scope: ApiKeyScope, on: boolean): void {
		this.scopes = on ? [...new Set([...this.scopes, scope])] : this.scopes.filter((s) => s !== scope);
	}

	async create(): Promise<boolean> {
		const owner = this.owner();
		if (!owner || !this.name.trim() || !this.scopes.length) return false;
		const body = { name: this.name.trim(), scopes: this.scopes, role: this.role, ...(this.expiry === "never" ? {} : { expiresInDays: Number(this.expiry) }) };
		return this.#run("create", async () => {
			const res = owner.kind === "user" ? await unwrap(api.POST("/v1/me/api-keys", { body })) : await unwrap(api.POST("/v1/orgs/{org}/api-keys", { params: { path: { org: owner.orgId } }, body }));
			this.revealed = { name: res.key.name, secret: res.secret, graceUntil: null };
			this.creating = false;
			await this.load();
		});
	}

	async rotate(): Promise<boolean> {
		const owner = this.owner();
		const key = this.rotating;
		if (!owner || !key) return false;
		const body = { graceHours: Number(this.grace) };
		return this.#run(`rotate:${key.id}`, async () => {
			const res =
				owner.kind === "user"
					? await unwrap(api.POST("/v1/me/api-keys/{id}/rotate", { params: { path: { id: key.id } }, body }))
					: await unwrap(api.POST("/v1/orgs/{org}/api-keys/{id}/rotate", { params: { path: { org: owner.orgId, id: key.id } }, body }));
			this.revealed = { name: res.key.name, secret: res.secret, graceUntil: res.key.previousExpiresAt ? new Date(res.key.previousExpiresAt).toLocaleString() : null };
			this.rotating = null;
			await this.load();
		});
	}

	async revoke(): Promise<boolean> {
		const owner = this.owner();
		const key = this.revoking;
		if (!owner || !key) return false;
		return this.#run(`revoke:${key.id}`, async () => {
			if (owner.kind === "user") await unwrap(api.DELETE("/v1/me/api-keys/{id}", { params: { path: { id: key.id } } }));
			else await unwrap(api.DELETE("/v1/orgs/{org}/api-keys/{id}", { params: { path: { org: owner.orgId, id: key.id } } }));
			this.revoking = null;
			this.keys = this.keys.filter((k) => k.id !== key.id);
		});
	}

	async #run(action: string, work: () => Promise<void>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = action;
		this.error = null;
		try {
			await work();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}
