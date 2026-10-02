<script lang="ts">
	import Badge from "../Badge.svelte";

	interface Props {
		/** Path inside the repo. */
		path: string;
		/** `owner/name` the file was extracted from. */
		repo: string;
		/** Plain preview lines. */
		lines?: string[];
		/** Pre-highlighted lines (highlight.js markup); wins over `lines`. */
		html?: string;
		/** Line range tag after the path, e.g. `:12–18`. */
		range?: string;
	}

	let { path, repo, lines = [], html, range }: Props = $props();
</script>

<!-- In a block with a height of its own the code takes the room between the path and the source line, and scrolls. -->
<div class="flex h-full flex-col overflow-hidden rounded-[12px] border border-accent/30 bg-surface leading-[normal]">
	<div class="flex flex-none items-center gap-[8px] border-b border-line-faint px-[11px] py-[8px]">
		<Badge tone="muted" size="xs">FILE · RO</Badge>
		<span class="flex min-w-0 flex-1 font-mono text-[11.5px]">
			<span class="truncate">{path}</span>
			{#if range}<span class="flex-none text-accent-text">{range}</span>{/if}
		</span>
	</div>
	<div class="hljs-host min-h-0 flex-1 overflow-auto overscroll-contain whitespace-pre px-[11px] py-[8px] font-mono text-[11px] leading-[1.7] text-fg-3">
		{#if html !== undefined}{@html html}{:else}{lines.join("\n")}{/if}
	</div>
	<div class="flex-none truncate px-[11px] pb-[8px] font-mono text-[10px] text-fg-6">from {repo}</div>
</div>
