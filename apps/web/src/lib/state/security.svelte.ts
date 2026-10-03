import type { components } from "@yard/shared/client";
import { encode } from "uqr";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { auth } from "./auth.svelte.ts";
import { errorText } from "./nav.ts";
import { createPasskey, passkeyErrorText, passkeysSupported } from "./webauthn.ts";

export type Passkey = components["schemas"]["Passkey"];

/** What is in flight, so the right button spins. */
export type SecurityAction = "setup" | "enable" | "disable" | "passkey" | `remove:${string}`;

/** A suggestion for a new passkey's name: the kind of device it is made on. */
export function devicePasskeyName(agent = typeof navigator === "undefined" ? "" : navigator.userAgent): string {
	if (/iPhone|iPad/.test(agent)) return "iPhone or iPad";
	if (/Android/.test(agent)) return "Android phone";
	if (/Macintosh|Mac OS X/.test(agent)) return "Mac";
	if (/Windows/.test(agent)) return "Windows PC";
	if (/Linux/.test(agent)) return "Linux computer";
	return "Passkey";
}

/** The `secret` of an authenticator setup in groups of four, as people type it into an app. */
export const groupSecret = (secret: string): string => secret.replace(/\s+/g, "").replace(/(.{4})(?=.)/g, "$1 ");

/**
 * Account → Security: the authenticator app (set up, confirm with a code, recovery codes shown once, turn off) and
 * passkeys (add, list, remove). Created per page. Methods report success as a boolean and leave the reason in `error`.
 */
export class SecurityState {
	/** The authenticator app is being set up: what it is to be told, until a code confirms it. */
	setup = $state.raw<{ secret: string; otpauthUrl: string; qr: boolean[][] } | null>(null);
	code = $state("");
	/** Shown once, right after the authenticator app was confirmed. */
	recoveryCodes = $state.raw<string[] | null>(null);
	/** "Turn off" was pressed: the dialog asks for a code. */
	disabling = $state(false);
	disableCode = $state("");

	passkeys = $state.raw<Passkey[]>([]);
	passkeysLoaded = $state(false);
	/** "Add a passkey" was pressed: its name is being typed. */
	naming = $state(false);
	passkeyName = $state("");
	removing = $state.raw<Passkey | null>(null);

	busy = $state<SecurityAction | null>(null);
	/** What went wrong, and where it is to be said. */
	error = $state<string | null>(null);
	errorAt = $state<"totp" | "disable" | "passkeys" | null>(null);
	readonly supported = passkeysSupported();

	get totpOn(): boolean {
		return auth.user?.twoFactor?.totp ?? false;
	}

	get recoveryLeft(): number {
		return auth.user?.twoFactor?.recoveryCodesLeft ?? 0;
	}

	errorFor(where: "totp" | "disable" | "passkeys"): string | null {
		return this.errorAt === where ? this.error : null;
	}

	async loadPasskeys(): Promise<void> {
		try {
			this.passkeys = (await unwrap(api.GET("/v1/auth/passkeys"))).passkeys;
			if (this.errorAt === "passkeys") this.#clear();
		} catch (err) {
			this.#fail("passkeys", errorText(err));
		} finally {
			this.passkeysLoaded = true;
		}
	}

	// ── Authenticator app ─────────────────────────────────────────────

	/** Asks the API for a new secret and shows it as a QR code. Nothing changes until a code confirms it. */
	startSetup(): Promise<boolean> {
		return this.#run("setup", "totp", async () => {
			const setup = await unwrap(api.POST("/v1/auth/2fa/totp/setup"));
			this.setup = { ...setup, qr: encode(setup.otpauthUrl, { ecc: "M", border: 0 }).data };
			this.code = "";
		});
	}

	cancelSetup(): void {
		this.setup = null;
		this.code = "";
		this.#clear();
	}

	/** Confirms the setup with a code from the app. The recovery codes come back, once. */
	enable(code = this.code): Promise<boolean> {
		if (code.length !== 6) return Promise.resolve(this.#fail("totp", "Enter the 6-digit code the app shows."));
		return this.#run("enable", "totp", async () => {
			try {
				const { recoveryCodes } = await unwrap(api.POST("/v1/auth/2fa/totp/enable", { body: { code } }));
				this.recoveryCodes = recoveryCodes;
			} catch (err) {
				this.code = "";
				throw codeError(err);
			}
			this.setup = null;
			this.code = "";
			await auth.refresh();
		});
	}

	/** The recovery codes were put away: they are not shown again. */
	dismissCodes(): void {
		this.recoveryCodes = null;
	}

	openDisable(): void {
		this.disableCode = "";
		this.#clear();
		this.disabling = true;
	}

	closeDisable(): void {
		this.disabling = false;
		this.disableCode = "";
		if (this.errorAt === "disable") this.#clear();
	}

	/** Turns the authenticator app off; a code from it (or a recovery code) proves it is the person. */
	disable(code = this.disableCode): Promise<boolean> {
		const value = code.replace(/\s+/g, "");
		if (value.length < 6) return Promise.resolve(this.#fail("disable", "Enter a code from the app, or a recovery code."));
		return this.#run("disable", "disable", async () => {
			try {
				await unwrap(api.POST("/v1/auth/2fa/totp/disable", { body: { code: value } }));
			} catch (err) {
				this.disableCode = "";
				throw codeError(err);
			}
			this.disabling = false;
			this.disableCode = "";
			this.recoveryCodes = null;
			await auth.refresh();
		});
	}

	// ── Passkeys ─────────────────────────────────────────────────────────

	startNaming(): void {
		this.passkeyName = devicePasskeyName();
		this.#clear();
		this.naming = true;
	}

	cancelNaming(): void {
		this.naming = false;
		if (this.errorAt === "passkeys") this.#clear();
	}

	/** Makes a passkey on this device (the browser asks the person) and stores it under the typed name. */
	addPasskey(): Promise<boolean> {
		const name = this.passkeyName.trim() || devicePasskeyName();
		return this.#run("passkey", "passkeys", async () => {
			const options = (await unwrap(api.POST("/v1/auth/passkeys/register/options"))) as Record<string, unknown>;
			let response: Record<string, unknown>;
			try {
				response = await createPasskey(options);
			} catch (err) {
				const text = passkeyErrorText(err, "create");
				// Closed by the person: back to the name, nothing to say.
				if (!text) throw QUIET;
				throw new Error(text);
			}
			const created = await unwrap(api.POST("/v1/auth/passkeys/register/verify", { body: { name: name.slice(0, 60), response } }));
			this.passkeys = [...this.passkeys.filter((p) => p.id !== created.id), created];
			this.naming = false;
			await auth.refresh();
		});
	}

	removePasskey(passkey: Passkey): Promise<boolean> {
		return this.#run(`remove:${passkey.id}`, "passkeys", async () => {
			await unwrap(api.DELETE("/v1/auth/passkeys/{id}", { params: { path: { id: passkey.id } } }));
			this.passkeys = this.passkeys.filter((p) => p.id !== passkey.id);
			this.removing = null;
			await auth.refresh();
		});
	}

	#clear(): void {
		this.error = null;
		this.errorAt = null;
	}

	#fail(where: "totp" | "disable" | "passkeys", message: string): false {
		this.error = message;
		this.errorAt = where;
		return false;
	}

	async #run(action: SecurityAction, where: "totp" | "disable" | "passkeys", work: () => Promise<void>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = action;
		this.#clear();
		try {
			await work();
			return true;
		} catch (err) {
			if (err !== QUIET) this.#fail(where, errorText(err));
			return false;
		} finally {
			this.busy = null;
		}
	}
}

const QUIET = new Error("quiet");

function codeError(err: unknown): unknown {
	if (err instanceof ApiRequestError && err.code === "code_invalid") return new ApiRequestError(err.status, err.code, "That code is not right. Codes change every 30 seconds: use the one the app shows now.");
	return err;
}
