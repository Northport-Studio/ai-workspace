/**
 * Mod dependencies at a switch (`mod: <id>` needs): what the API answers when turning a mod off would leave another
 * without what it needs (409 `mod_needed_by`), or turning one on finds a mod it needs off (409 `mod_needs_off`), and
 * the question the switch asks then. Pure, for `switch-ask.svelte.ts` and its tests.
 */
import type { ModLink } from "@yard/shared/contract";
import { ApiRequestError } from "#lib/api.ts";

export type SwitchConflict = { code: "mod_needed_by" | "mod_needs_off"; mods: ModLink[] };

/** The conflict in an error from `PUT …/enabled`, or null for any other error. */
export function switchConflict(err: unknown): SwitchConflict | null {
	if (!(err instanceof ApiRequestError) || err.status !== 409) return null;
	if (err.code !== "mod_needed_by" && err.code !== "mod_needs_off") return null;
	const mods = Array.isArray(err.body?.mods) ? (err.body.mods as ModLink[]) : [];
	return { code: err.code, mods };
}

/** `A`, `A and B`, `A, B and C`. */
export function nameList(mods: readonly { name: string }[]): string {
	const names = mods.map((m) => m.name);
	return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export interface SwitchQuestion {
	title: string;
	body: string;
	/** The main button: turn it off anyway, or turn the needed mods on too. */
	confirmLabel: string;
	/** Turning on: a second button that turns on only this one. */
	aloneLabel: string | null;
	tone: "accent" | "danger";
}

/** The words of the question, as the prototype puts it ("Turning Preview off asks first"). */
export function switchQuestion(modName: string, conflict: SwitchConflict): SwitchQuestion {
	const names = nameList(conflict.mods);
	const many = conflict.mods.length > 1;
	if (conflict.code === "mod_needed_by")
		return {
			title: `Turn ${modName} off?`,
			body: `${names} ${many ? "need" : "needs"} ${modName}. With it off, what they add from it stops working until it is on again. Their data stays.`,
			confirmLabel: `Turn ${modName} off`,
			aloneLabel: null,
			tone: "danger",
		};
	return {
		title: `${modName} needs ${names}`,
		body: `${names} ${many ? "are" : "is"} off here. Turn ${many ? "them" : "it"} on too, or turn on only ${modName}: what it uses from ${many ? "them" : "it"} stays hidden until then.`,
		confirmLabel: `Turn on ${many ? "all" : "both"}`,
		aloneLabel: `Only ${modName}`,
		tone: "accent",
	};
}

/** The person's answer: what to send with the switch again, or nothing (Cancel). */
export type SwitchAnswer = "confirm" | "alone" | "cancel";

export function answerBody(conflict: SwitchConflict, answer: Exclude<SwitchAnswer, "cancel">): { confirm?: boolean; withNeeded?: boolean } {
	if (conflict.code === "mod_needed_by") return { confirm: true };
	return { withNeeded: answer === "confirm" };
}
