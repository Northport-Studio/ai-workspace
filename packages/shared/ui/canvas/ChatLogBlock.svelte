<script lang="ts" module>
	export interface ChatLogLine {
		text: string;
		/** `user` is the person's message, `muted` agent text, `accent`/`green` log lines. */
		tone: "user" | "muted" | "accent" | "green";
	}

	const TONES: Record<ChatLogLine["tone"], string> = {
		user: "text-fg",
		muted: "text-(--text-2)",
		accent: "text-accent-text",
		green: "text-ok-text",
	};
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Tag from "../Tag.svelte";

	interface Props {
		/** Title of the container the log belongs to. */
		title: string;
		/** Total number of messages. */
		count: number;
		/** The last few lines. */
		lines: ChatLogLine[];
		/** Show each line whole instead of cutting it at the edge (a block made taller has room for that). */
		wrap?: boolean;
	}

	let { title, count, lines, wrap = false }: Props = $props();
</script>

<div class="flex h-full flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
	<div class="flex flex-none items-center gap-2 border-b border-line px-3 py-2">
		<Tag>Chat log</Tag>
		<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) font-semibold">{title}</span>
		<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{count} {count === 1 ? "message" : "messages"}</span>
	</div>
	<!-- Focusable so the keyboard can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div role="region" aria-label="Messages in {title}" tabindex="0" data-scroll class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-3 py-2">
		{#each lines as line, i (i)}
			<span class={cx("flex-none text-(length:--text-sm)/(--lh)", wrap ? "whitespace-pre-wrap break-words" : "truncate", TONES[line.tone])}>{line.text}</span>
		{:else}
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">No messages yet</span>
		{/each}
	</div>
</div>
