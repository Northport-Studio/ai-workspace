<script lang="ts">
	interface Props {
		text?: string;
		/** Pre-highlighted markup (highlight.js); wins over `text`. Must be escaped by the caller. */
		html?: string;
		/** Show a line-number gutter. */
		numbers?: boolean;
	}

	let { text = "", html, numbers = false }: Props = $props();

	const lineCount = $derived((html ?? text).split("\n").length);
	const gutter = $derived(Array.from({ length: lineCount }, (_, i) => i + 1).join("\n"));
</script>

<div class="hljs-host flex min-h-0 flex-1 items-start overflow-auto px-[22px] py-[18px] font-mono text-small text-fg">
	{#if numbers}
		<pre class="m-0 mr-[18px] flex-none select-none text-right font-[inherit] text-fg-muted" aria-hidden="true">{gutter}</pre>
	{/if}
	<pre class="m-0 flex-none font-[inherit]">{#if html !== undefined}{@html html}{:else}{text}{/if}</pre>
</div>
