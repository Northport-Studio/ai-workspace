/**
 * The org's login vault and named secrets (A65, DM38, DM39), beside the Vault in Secrets settings. A login is a
 * sign-in a flow's browser or HTTP step uses by its `lgn_` id; a named secret is what a flow lists by name. A secret's
 * value is sealed here in the browser to the org vault and sent only as the envelope; the form forgets it as soon as
 * it is sent. Nothing here reads a value or a session back: the API returns neither.
 */
import { LOGIN_RETAIN_DAYS, type LoginVaultEntry, type SecretNameView } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { sealForOrg, withSealed } from "#lib/vault.ts";
import { sessionOf, type ReloginForm } from "./login-session.ts";

/** The Re-login route is new: the generated client knows it after codegen, so it is called untyped until then. */
type LooseSession = { POST(path: "/v1/vault/logins/{id}/session", init: { params: { path: { id: string } }; body: unknown }): Promise<never> };

/** The new-login form. */
export interface LoginForm {
	domain: string;
	label: string;
}

/** The secret form: a new name with its value, or a value for one already named (`id`). */
export interface SecretForm {
	id: string | null;
	name: string;
	value: string;
	visibility: SecretNameView["visibility"];
}

export const SECRET_NAME = /^[A-Z_][A-Z0-9_]*$/;

/** What a secret's name may be, as people type it: upper case, digits and `_`. */
export function secretNameText(text: string): string {
	return text.toUpperCase().replace(/[^A-Z0-9_]/g, "_");
}

export class VaultNamesState {
	logins = $state.raw<LoginVaultEntry[]>([]);
	secrets = $state.raw<SecretNameView[]>([]);
	loaded = $state(false);
	/** Members see the shared secret names but not the login vault. */
	loginsHidden = $state(false);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);

	login = $state<LoginForm | null>(null);
	loginError = $state<string | null>(null);
	secret = $state<SecretForm | null>(null);
	secretError = $state<string | null>(null);
	/** Re-login: the login a new session is being entered for. */
	relogin = $state<ReloginForm | null>(null);
	reloginError = $state<string | null>(null);

	constructor(
		private readonly org: () => string | null | undefined,
		private readonly notify: (text: string, tone?: "default" | "error") => void = () => {},
	) {}

	async load(): Promise<void> {
		const org = this.org();
		if (!org) return;
		try {
			const [names, logins] = await Promise.all([
				unwrap(api.GET("/v1/orgs/{org}/secret-names", { params: { path: { org }, query: {} } })),
				unwrap(api.GET("/v1/orgs/{org}/vault/logins", { params: { path: { org }, query: {} } })).catch((err: { status?: number }) => {
					if (err.status === 403) return null;
					throw err;
				}),
			]);
			this.secrets = names.names;
			this.logins = logins?.logins ?? [];
			this.loginsHidden = !logins;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	// ── Logins ─────────────────────────────────────────────────────────

	openLogin(): void {
		this.login = { domain: "", label: "" };
		this.loginError = null;
	}

	editLogin(patch: Partial<LoginForm>): void {
		if (this.login) this.login = { ...this.login, ...patch };
	}

	closeLogin(): void {
		this.login = null;
		this.loginError = null;
	}

	/** Adds the sign-in; it waits for a first sign-in (no session is stored until then). */
	async addLogin(): Promise<void> {
		const org = this.org();
		const f = this.login;
		if (!org || !f?.domain.trim()) return;
		this.busy = "login";
		try {
			const entry = await unwrap(api.POST("/v1/orgs/{org}/vault/logins", { params: { path: { org } }, body: { domain: f.domain.trim(), retainDays: LOGIN_RETAIN_DAYS, ...(f.label.trim() ? { label: f.label.trim() } : {}) } }));
			this.logins = [...this.logins, entry as LoginVaultEntry];
			this.login = null;
			this.notify(`Added ${(entry as LoginVaultEntry).label ?? f.domain}. Its first sign-in stores the session.`);
		} catch (err) {
			this.loginError = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	openRelogin(id: string): void {
		this.relogin = { id, username: "", password: "", cookies: "" };
		this.reloginError = null;
	}

	editRelogin(patch: Partial<Omit<ReloginForm, "id">>): void {
		if (this.relogin) this.relogin = { ...this.relogin, ...patch };
		this.reloginError = null;
	}

	closeRelogin(): void {
		this.relogin = null;
		this.reloginError = null;
	}

	/** Seals the new session to the org vault in the browser and sends only the envelope; the form is gone after. */
	async saveRelogin(): Promise<void> {
		const org = this.org();
		const f = this.relogin;
		if (!org || !f) return;
		const session = sessionOf(f);
		if ("error" in session) return void (this.reloginError = session.error);
		this.busy = f.id;
		try {
			const loose = api as unknown as LooseSession;
			const entry = (await withSealed(
				(fresh) => sealForOrg(org, session.json, { fresh }),
				async (sealed) => await unwrap(loose.POST("/v1/vault/logins/{id}/session", { params: { path: { id: f.id } }, body: { sealed, ...(session.expiresAt ? { expiresAt: session.expiresAt } : {}) } })),
			)) as LoginVaultEntry;
			this.logins = this.logins.map((l) => (l.id === entry.id ? entry : l));
			this.relogin = null;
			this.notify(`Signed in to ${entry.label ?? entry.domain} again`);
		} catch (err) {
			this.reloginError = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	async removeLogin(id: string): Promise<void> {
		this.busy = id;
		try {
			await unwrap(api.DELETE("/v1/vault/logins/{id}", { params: { path: { id } } }));
			this.logins = this.logins.filter((l) => l.id !== id);
		} catch (err) {
			this.notify(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	// ── Named secrets ──────────────────────────────────────────────────

	/** A new secret, or a value for one already named (one an agent asked for, or to replace). */
	openSecret(existing?: SecretNameView): void {
		this.secret = existing ? { id: existing.id, name: existing.name, value: "", visibility: existing.visibility } : { id: null, name: "", value: "", visibility: "owners" };
		this.secretError = null;
	}

	editSecret(patch: Partial<SecretForm>): void {
		if (!this.secret) return;
		this.secret = { ...this.secret, ...patch, ...(patch.name !== undefined ? { name: secretNameText(patch.name) } : {}) };
	}

	closeSecret(): void {
		this.secret = null;
		this.secretError = null;
	}

	#replace(view: SecretNameView): void {
		this.secrets = this.secrets.some((s) => s.id === view.id) ? this.secrets.map((s) => (s.id === view.id ? view : s)) : [...this.secrets, view].sort((a, b) => a.name.localeCompare(b.name));
	}

	/** Seals the value to the org vault and sends only the envelope; the form, and the value with it, is gone after. */
	async saveSecret(): Promise<void> {
		const org = this.org();
		const f = this.secret;
		if (!org || !f) return;
		if (!SECRET_NAME.test(f.name)) return void (this.secretError = "A name is upper case letters, digits and _, like STRIPE_KEY.");
		if (!f.value) return void (this.secretError = "Enter the value.");
		this.busy = "secret";
		try {
			const view = await withSealed(
				(fresh) => sealForOrg(org, f.value, { fresh }),
				async (sealed) =>
					(f.id
						? await unwrap(api.PUT("/v1/orgs/{org}/secret-names/{id}/value", { params: { path: { org, id: f.id } }, body: { sealed } }))
						: await unwrap(api.POST("/v1/orgs/{org}/secret-names", { params: { path: { org } }, body: { name: f.name, projectId: null, visibility: f.visibility, sealed } }))) as SecretNameView,
			);
			this.#replace(view);
			this.secret = null;
			this.notify(f.id ? `${view.name} is set` : `${view.name} is stored, sealed to the vault`);
		} catch (err) {
			this.secretError = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	async rename(id: string, name: string): Promise<void> {
		const org = this.org();
		const next = secretNameText(name.trim());
		const current = this.secrets.find((s) => s.id === id);
		if (!org || !current || next === current.name) return;
		if (!SECRET_NAME.test(next)) return void this.notify("A name is upper case letters, digits and _.", "error");
		await this.#patch(org, id, { name: next });
	}

	async setVisibility(id: string, visibility: SecretNameView["visibility"]): Promise<void> {
		const org = this.org();
		if (org) await this.#patch(org, id, { visibility });
	}

	async #patch(org: string, id: string, body: { name?: string; visibility?: SecretNameView["visibility"] }): Promise<void> {
		this.busy = id;
		try {
			this.#replace((await unwrap(api.PATCH("/v1/orgs/{org}/secret-names/{id}", { params: { path: { org, id } }, body }))) as SecretNameView);
		} catch (err) {
			this.notify(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}
}
