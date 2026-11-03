import { onMount } from "svelte";
import { copyText } from "#lib/format/nav.ts";
import { auth, type PrimaryFactor } from "#lib/state/auth.svelte.ts";
import { SecurityState } from "#lib/state/security.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** Account → Security: the password form, and what the sign-in methods say when they change. Create while the tab starts. */
export class SecurityTabView {
	readonly security = new SecurityState();

	current = $state("");
	next = $state("");
	changing = $state(false);
	/** The password form was sent: `authError` is its answer. */
	tried = $state(false);

	constructor() {
		auth.clearError();
		onMount(() => void this.security.loadPasskeys());
	}

	get authBusy(): boolean {
		return auth.busy;
	}

	get authError(): string | null {
		return auth.error;
	}

	changePassword = async (event: SubmitEvent) => {
		event.preventDefault();
		if (auth.busy) return;
		this.changing = true;
		this.tried = true;
		const ok = await auth.changePassword(this.current, this.next);
		this.changing = false;
		if (ok) {
			this.current = "";
			this.next = "";
			toasts.show("Password changed. Other devices were signed out.");
		}
	};

	enable = async (code: string) => {
		if (await this.security.enable(code)) toasts.show("Two-step sign-in is on");
	};

	disable = async () => {
		if (await this.security.disable()) toasts.show("The authenticator app is turned off");
	};

	enableEmail = async (code: string) => {
		if (await this.security.enableEmail(code)) toasts.show("Email codes are back on as a backup");
	};

	disableEmail = async () => {
		if (await this.security.disableEmail()) toasts.show("Email codes are turned off");
	};

	choosePreferred = async (value: string) => {
		const method = value as PrimaryFactor;
		if (method === this.security.preferred) return;
		if (await this.security.setPreferred(method)) toasts.show(`Sign-in now starts with: ${this.security.methods.find((m) => m.value === method)?.label.toLowerCase()}`);
	};

	copyCodes = async () => {
		if (this.security.recoveryCodes && (await copyText(this.security.recoveryCodes.join("\n")))) toasts.show("Recovery codes copied");
		else toasts.show("Copy failed. Select the codes and copy them by hand.", "error");
	};

	downloadCodes = () => {
		const codes = this.security.recoveryCodes;
		if (!codes) return;
		const text = `Yard recovery codes for ${auth.user?.email ?? "your account"}\nEach code signs you in once.\n\n${codes.join("\n")}\n`;
		const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
		const link = Object.assign(document.createElement("a"), { href: url, download: "yard-recovery-codes.txt" });
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	};

	copySecret = async () => {
		if (this.security.setup && (await copyText(this.security.setup.secret))) toasts.show("Key copied");
	};

	addPasskey = async () => {
		if (await this.security.addPasskey()) toasts.show("Passkey added");
	};

	confirmRemove = async () => {
		const passkey = this.security.removing;
		if (passkey && (await this.security.removePasskey(passkey))) toasts.show(`Removed ${passkey.name}`);
	};
}
