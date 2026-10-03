<script lang="ts" module>
	export type NotificationKind = "needs_input" | "done" | "error";
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import StatusDot from "../StatusDot.svelte";

	interface Props {
		text: string;
		/** Relative time, e.g. `4m ago`. */
		when: string;
		kind: NotificationKind;
		unread: boolean;
		onselect: () => void;
	}

	let { text, when, kind, unread, onselect }: Props = $props();

	const TONES = { needs_input: "amber", done: "green", error: "red" } as const;
	const LABELS = { needs_input: "needs input", done: "done", error: "error" };
</script>

<button
	type="button"
	onclick={onselect}
	class={cx(
		"flex w-full items-start gap-[10px] rounded-[7px] border-none px-[8px] py-[8px] text-left transition-colors duration-100 hover:bg-hover-3",
		unread ? "bg-accent/8" : "bg-transparent",
	)}
>
	<span class="flex h-[19px] flex-none items-center"><StatusDot tone={TONES[kind]} size={7} label={LABELS[kind]} /></span>
	<span class="flex min-w-0 flex-1 flex-col gap-[2px]">
		<span class={cx("break-words text-[13px] leading-[1.45]", unread ? "text-fg" : "text-fg-3")}>{text}</span>
		<span class="text-[11.5px] text-fg-5">{when}</span>
	</span>
	{#if unread}<span class="mt-[7px] h-[6px] w-[6px] flex-none rounded-full bg-accent" role="img" aria-label="unread"></span>{/if}
</button>
