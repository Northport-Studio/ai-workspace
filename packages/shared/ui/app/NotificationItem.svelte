<script lang="ts" module>
	export type NotificationKind = "needs_input" | "done" | "error" | "monitor";
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		/** What happened, in a few words: "Needs your input". */
		title: string;
		/** Where it happened: a project's or monitor's name, set in mono. */
		where?: string;
		/** What happened, up to three lines (line breaks kept), at full contrast. */
		text?: string;
		/** Relative time, e.g. `4m ago`. */
		when: string;
		kind: NotificationKind;
		unread: boolean;
		/** What it asked for was done (here, by someone else or elsewhere): a small "Handled" label. */
		handled?: boolean;
		onselect: () => void;
	}

	let { title, where, text, when, kind, unread, handled = false, onselect }: Props = $props();

	const TILE: Record<NotificationKind, string> = { needs_input: "bg-warn-bg text-warn-text", done: "bg-ok-bg text-ok-text", error: "bg-danger-bg text-danger-text", monitor: "bg-info-bg text-info-text" };
	const ICON: Record<NotificationKind, IconName> = { needs_input: "alert", done: "check-circle", error: "x-circle", monitor: "activity" };
	const LABELS: Record<NotificationKind, string> = { needs_input: "Needs input", done: "Done", error: "Error", monitor: "Monitor" };
</script>

<!-- Unread is a bar at the left and a bold title, never a fill that dims the text. -->
<button
	type="button"
	onclick={onselect}
	class="relative flex w-full items-start gap-3 rounded-(--r-2) border-none bg-transparent px-3 py-2.5 text-left text-fg transition-colors duration-150 hover:bg-(--hover)"
	data-unread={unread || undefined}
	data-handled={handled || undefined}
>
	{#if unread}<span class="absolute inset-y-2 left-0 w-[3px] rounded-full bg-accent-text" aria-hidden="true"></span>{/if}
	<span class={cx("mt-0.5 grid size-8 flex-none place-items-center rounded-(--r-2)", TILE[kind])} title={LABELS[kind]}><Icon name={ICON[kind]} size={16} /></span>
	<span class="flex min-w-0 flex-1 flex-col gap-0.5">
		<span class="flex items-baseline gap-2">
			<span class={cx("min-w-0 flex-1 truncate text-(length:--text-md)/(--lh)", unread ? "font-semibold" : "font-medium")}>{title}</span>
			{#if handled}<span class="flex-none rounded-full bg-(--press) px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-notification-handled>Handled</span>{/if}
			<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{when}</span>
		</span>
		{#if where}<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{where}</span>{/if}
		{#if text}<span class="line-clamp-3 whitespace-pre-line break-words text-(length:--text-sm)/(--lh) text-fg" data-notification-preview>{text}</span>{/if}
		<span class="sr-only">{LABELS[kind]}{unread ? ", unread" : ""}{handled ? ", handled" : ""}</span>
	</span>
</button>
