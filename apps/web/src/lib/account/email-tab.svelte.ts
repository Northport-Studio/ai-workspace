import { EmailPreferencesState, type EmailCategory } from "#lib/state/email-preferences.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** Account → Email: the switches, saved at once and said in a toast. */
export function emailTab() {
	const email = new EmailPreferencesState();

	async function change(id: EmailCategory, label: string, on: boolean) {
		if (await email.set(id, on)) toasts.show(`${label}: ${on ? "on" : "off"}`);
	}

	return { email, change };
}
