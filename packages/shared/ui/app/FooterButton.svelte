<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import type { StatusTone } from "../Status.svelte";

	type LegacyTone = "accent" | "green" | "red" | "amber" | "muted";

	interface Props {
		/** The word that says the state ("Healthy", "Runner offline"): the leading icon never stands alone. */
		label: string;
		/** Its panel or popover is open. */
		active?: boolean;
		/** `warn` is the unsaved-changes chip. (`amber` is the old name.) */
		tone?: "default" | "warn" | "amber";
		/** Leading status icon, in the status tone. The old names (`green`, `amber`, `red`, `muted`) still map; `accent` shows a commit icon. */
		dot?: StatusTone | LegacyTone;
		/** A leading icon for a plain action ("Send feedback"); a status uses `dot`. */
		icon?: IconName;
		/** Code before the label, in the monospace face: the hash in "e18f4a5 on main", the runner in "northport-gpu-01 online". */
		code?: string;
		/** The label is a name a machine has (a runner): set in the monospace face. */
		mono?: boolean;
		/** The tooltip, when the label does not say it all. */
		tip?: string;
		/** Set on the button, for tests and the callers that look it up. */
		data?: Record<string, string | undefined>;
		onclick: (event: MouseEvent) => void;
	}

	let { label, active = false, tone = "default", dot, icon, code, mono = false, tip, data = {}, onclick }: Props = $props();

	const LEGACY: Record<LegacyTone, StatusTone> = { accent: "info", green: "ok", amber: "warn", red: "danger", muted: "neutral" };
	const ICON: Record<StatusTone, IconName> = { ok: "check-circle", warn: "alert", danger: "x-circle", info: "commit", neutral: "circle" };
	const TEXT: Record<StatusTone, string> = { ok: "text-ok-text", warn: "text-warn-text", danger: "text-danger-text", info: "text-fg-muted", neutral: "text-fg-muted" };
	const resolved = $derived(dot ? ((LEGACY as Record<string, StatusTone>)[dot] ?? (dot as StatusTone)) : null);
	const warn = $derived(tone === "warn" || tone === "amber");
</script>

<button
	{...data}
	type="button"
	{onclick}
	aria-pressed={active}
	title={tip ?? [code, label].filter(Boolean).join(" ")}
	class={cx(
		"flex h-7 min-w-0 flex-none items-center gap-2 whitespace-nowrap rounded-control border-none px-1 text-small transition-colors duration-150 max-sm:h-11 max-sm:flex-initial",
		warn ? "bg-warn-bg px-2 text-warn-text hover:bg-warn-bg" : active ? "bg-surface-active text-fg" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg",
	)}
>
	{#if resolved}<Icon name={ICON[resolved]} size={14} class={cx("flex-none", TEXT[resolved])} />{:else if icon}<Icon name={icon} size={14} class="flex-none text-fg-muted" />{/if}
	{#if code}<span class="min-w-0 truncate font-mono">{code}</span>{/if}
	{#if label}<span class={cx("min-w-0 truncate", mono && "font-mono")}>{label}</span>{/if}
</button>
