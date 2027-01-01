/**
 * The one tone map: what a status word means as a tone, and the token classes each tone draws with
 * (docs/design/tokens.md: `--ok`, `--warn`, `--danger`, `--info` fill status icons and dots; the `-text`
 * shades set words; the `-bg` shades fill chips). A status is always a word with its tone, never a colour alone.
 */
import { toneOf } from "../src/view/index.ts";
import type { StatusTone } from "./Status.svelte";

export const STATUS_TONES: readonly StatusTone[] = ["ok", "warn", "danger", "info", "neutral"];

/** Other names callers and views give a tone: the old colour names and a view's words. */
const ALIAS: Record<string, StatusTone> = { success: "ok", green: "ok", warning: "warn", amber: "warn", red: "danger", accent: "info", muted: "neutral" };

/** The tone a name stands for: a tone's own name, an old colour name ("amber") or a view's word ("success"). */
export function toneNamed(name: unknown): StatusTone | undefined {
	const key = String(name ?? "");
	if ((STATUS_TONES as readonly string[]).includes(key)) return key as StatusTone;
	return Object.hasOwn(ALIAS, key) ? ALIAS[key] : undefined;
}

/** The tone of a status: a tone's name as it is, otherwise the word read as a state ("running", "failed"). */
export function statusTone(status: unknown): StatusTone {
	return toneNamed(status) ?? toneOf(status);
}

/** Solid fill: a status dot, a bar. Neutral is the muted text colour. */
export const TONE_BG: Record<StatusTone, string> = { ok: "bg-ok", warn: "bg-warn", danger: "bg-danger", info: "bg-info", neutral: "bg-(--text-2)" };

/** A status word or icon. */
export const TONE_TEXT: Record<StatusTone, string> = { ok: "text-ok-text", warn: "text-warn-text", danger: "text-danger-text", info: "text-info-text", neutral: "text-(--text-2)" };

/** A filled chip: the tone's light background with its text. */
export const TONE_CHIP: Record<StatusTone, string> = {
	ok: "bg-ok-bg text-ok-text",
	warn: "bg-warn-bg text-warn-text",
	danger: "bg-danger-bg text-danger-text",
	info: "bg-info-bg text-info-text",
	neutral: "bg-(--hover) text-(--text-2)",
};

/** Pane's name for a tone (`.p-badge.success`, `.p-alert.warning`, `.p-status.info`); neutral has no class. */
export const PANE_TONE: Record<StatusTone, "success" | "warning" | "danger" | "info" | ""> = { ok: "success", warn: "warning", danger: "danger", info: "info", neutral: "" };
