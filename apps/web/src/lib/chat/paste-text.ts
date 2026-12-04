import { pasteThreshold, type PasteTextRule } from "@yard/shared";
import { preferences } from "#lib/state/preferences.svelte.ts";

/**
 * How a composer that attaches files treats pasted text: the person's threshold (Account → Composer) and the most
 * the field may send. Read where the composer's props are made, so a changed setting applies to the next paste.
 */
export function pasteTextRule(limit: number | null): PasteTextRule {
	return { threshold: pasteThreshold(preferences.value), limit };
}
