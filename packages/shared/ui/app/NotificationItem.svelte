<script lang="ts" module>
	export type NotificationKind = "needs_input" | "done" | "error" | "monitor";
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Status, { type StatusTone } from "../Status.svelte";

	interface Props {
		text: string;
		/** Relative time, e.g. `4m ago`. */
		when: string;
		kind: NotificationKind;
		unread: boolean;
		onselect: () => void;
	}

	let { text, when, kind, unread, onselect }: Props = $props();

	const TONES: Record<NotificationKind, StatusTone> = { needs_input: "warn", done: "ok", error: "danger", monitor: "info" };
	const LABELS: Record<NotificationKind, string> = { needs_input: "Needs input", done: "Done", error: "Error", monitor: "Monitor" };
</script>

<button
	type="button"
	onclick={onselect}
	class={cx(
		"flex w-full items-start gap-2.5 rounded-control border-none p-2 text-left transition-colors duration-150 hover:bg-surface-hover",
		unread ? "bg-surface-active" : "bg-transparent",
	)}
>
	<span class="flex h-6 flex-none items-center"><Status variant="icon" tone={TONES[kind]} label={LABELS[kind]} /></span>
	<span class="flex min-w-0 flex-1 flex-col gap-0.5">
		<span class={cx("break-words text-body", unread ? "font-medium text-fg" : "text-fg")}>{text}</span>
		<span class="text-small text-fg-muted">{when}{#if unread}<span class="sr-only">, unread</span>{/if}</span>
	</span>
	{#if unread}<span class="mt-2.5 size-2 flex-none rounded-full bg-accent-text" aria-hidden="true"></span>{/if}
</button>
