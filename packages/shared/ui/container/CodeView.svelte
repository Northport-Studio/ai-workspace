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

<!-- Focusable so the keyboard can scroll it. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div role="region" aria-label="Code" tabindex="0" class="hljs-host flex min-h-0 flex-1 items-start overflow-auto px-5 py-4 font-mono text-small text-fg">
	{#if numbers}
		<pre class="m-0 mr-4 flex-none select-none text-right font-[inherit] text-fg-muted" aria-hidden="true">{gutter}</pre>
	{/if}
	<pre class="m-0 flex-none font-[inherit]">{#if html !== undefined}{@html html}{:else}{text}{/if}</pre>
</div>
