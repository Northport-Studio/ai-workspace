<script lang="ts" module>
	export interface ChatLogLine {
		text: string;
		/** `user` is the person's message, `muted` agent text, `accent`/`green` log lines. */
		tone: "user" | "muted" | "accent" | "green";
	}

	const TONES: Record<ChatLogLine["tone"], string> = {
		user: "text-fg",
		muted: "text-fg-muted",
		accent: "text-accent-text",
		green: "text-ok-text",
	};
</script>

<script lang="ts">
	import Badge from "../Badge.svelte";
	import { cx } from "../cx.ts";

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

<div class="flex h-full flex-col overflow-hidden rounded-panel border border-accent bg-surface">
	<div class="flex flex-none items-center gap-[8px] border-b border-line px-[11px] py-[8px]">
		<Badge size="xs">CHAT LOG</Badge>
		<span class="min-w-0 flex-1 truncate text-small font-medium">{title}</span>
		<span class="flex-none font-mono text-small text-fg-muted">{count} msgs</span>
	</div>
	<div class="flex min-h-0 flex-1 flex-col gap-[4px] overflow-y-auto overscroll-contain px-[11px] py-[8px]">
		{#each lines as line, i (i)}
			<span class={cx("flex-none font-mono text-small", wrap ? "whitespace-pre-wrap break-words" : "truncate", TONES[line.tone])}>{line.text}</span>
		{:else}
			<span class="font-mono text-small text-fg-muted">No messages yet</span>
		{/each}
	</div>
</div>
