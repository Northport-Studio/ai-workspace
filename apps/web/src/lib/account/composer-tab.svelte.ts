import { PASTE_AS_FILE_DEFAULT, PASTE_AS_FILE_MAX, PASTE_AS_FILE_MIN, pasteThreshold } from "@yard/shared";
import { preferences } from "#lib/state/preferences.svelte.ts";

/** Why a typed threshold is refused; null when it can be saved. */
export function thresholdError(text: string): string | null {
	const n = Number(text.trim());
	if (!text.trim() || !Number.isInteger(n)) return "Type a whole number of characters.";
	if (n < PASTE_AS_FILE_MIN || n > PASTE_AS_FILE_MAX) return `Between ${PASTE_AS_FILE_MIN.toLocaleString("en")} and ${PASTE_AS_FILE_MAX.toLocaleString("en")} characters.`;
	return null;
}

/** Account → Composer: from how many characters pasted text is attached as a file. Kept on the account. */
export class ComposerTabView {
	/** The saved threshold; null when long pastes stay text. */
	readonly threshold = $derived(pasteThreshold(preferences.value));
	readonly on = $derived(this.threshold !== null);
	/** What the number field holds while it is typed in; null shows the saved value. */
	draft = $state<string | null>(null);
	/** The number the switch turns back on with. */
	#last = PASTE_AS_FILE_DEFAULT;

	readonly shown = $derived(this.draft ?? String(this.threshold ?? this.#last));
	readonly error = $derived(this.draft === null ? null : thresholdError(this.draft));

	load = () => void preferences.load();

	setOn = (on: boolean) => {
		if (!on && this.threshold !== null) this.#last = this.threshold;
		this.draft = null;
		preferences.update({ composer: { pasteAsFileAt: on ? this.#last : null } });
	};

	type = (text: string) => {
		this.draft = text;
	};

	/** Saves the typed number once it is a valid one (on change, Enter or leaving the field). */
	commit = () => {
		if (this.draft === null || thresholdError(this.draft)) return;
		const at = Number(this.draft.trim());
		this.#last = at;
		this.draft = null;
		preferences.update({ composer: { pasteAsFileAt: at } });
	};
}
