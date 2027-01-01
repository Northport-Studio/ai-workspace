/**
 * You → Account (O10): your name (saved by the page's Save), your email and whether it is verified, and signing out.
 * Made by the settings page while the section is open (`draw.system`).
 */
import { goto } from "$app/navigation";
import { SettingsForm } from "@yard/shared/ui";
import { auth, type User } from "#lib/state/auth.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { SectionContext } from "../../registry.ts";

type Values = { name: string };

export class AccountSystem {
	readonly form: SettingsForm<Values>;
	signingOut = $state(false);
	readonly #ctx: SectionContext;

	constructor(ctx: SectionContext) {
		this.#ctx = ctx;
		this.form = new SettingsForm<Values>({ name: auth.user?.name ?? "" });
	}

	get user(): User | null {
		return auth.user;
	}

	/** Called when the section shows: the name form joins the page's Save. Answers the unregister. */
	mount = (): (() => void) => {
		auth.clearError();
		return this.#ctx.register(this.form as unknown as SettingsForm<Record<string, unknown>>, async (values) => {
			const name = String(values.name ?? "").trim();
			if (!name) throw new Error("Type a name");
			if (!(await auth.updateProfile(name))) throw new Error(auth.error ?? "Could not save the name");
			toasts.show("Name saved");
			return { name: auth.user?.name ?? name };
		});
	};

	setName = (value: string) => {
		this.form.set("name", value);
		this.form.error("name", value.trim() ? null : "Type a name");
	};

	signOut = async () => {
		if (this.signingOut) return;
		this.signingOut = true;
		const ok = await auth.signOut();
		this.signingOut = false;
		if (ok) await goto("/signin");
		else toasts.show(auth.error ?? "Could not sign out", "error");
	};
}

export const create = (ctx: SectionContext) => new AccountSystem(ctx);
