<script lang="ts" module>
	/** A filter already applied, shown as a token before the text (`status: open`). */
	export interface SearchToken {
		key: string;
		value: string;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";

	interface Props {
		value: string;
		onchange: (value: string) => void;
		tokens?: SearchToken[];
		placeholder?: string;
		/** `lg` is the page-level search (a catalog, the file finder). */
		size?: "md" | "lg";
		/** A key hint shown while the field is empty, e.g. `⌘K`. */
		shortcut?: string;
		/** Removes a token (its button, or Backspace in an empty field takes the last one). */
		onremovetoken?: (key: string) => void;
		/** Enter in the field. */
		onsubmit?: (value: string) => void;
		autofocus?: boolean;
		/** The design system's state sheets: draw focus without the pointer. */
		show?: "focus";
		class?: string;
	}

	let { value, onchange, tokens = [], placeholder = "Search", size = "md", shortcut, onremovetoken, onsubmit, autofocus = false, show, class: klass = "" }: Props = $props();

	function keydown(event: KeyboardEvent) {
		if (event.key === "Enter" && onsubmit) {
			event.preventDefault();
			onsubmit(value);
		} else if (event.key === "Backspace" && value === "" && tokens.length && onremovetoken) {
			event.preventDefault();
			onremovetoken(tokens[tokens.length - 1]!.key);
		} else if (event.key === "Escape" && value !== "") {
			event.preventDefault();
			event.stopPropagation();
			onchange("");
		}
	}
</script>

<div role="search" class={["p-search", size === "lg" && "lg", show === "focus" && "is-focus", klass]}>
	<Icon name="search" size="md" class="p-i" />
	{#each tokens as token (token.key)}
		<span class="p-token">
			<span class="p-tk-op">{token.key}:</span><b>{token.value}</b>
			{#if onremovetoken}
				<button type="button" aria-label="Remove the {token.key} filter" onclick={() => onremovetoken(token.key)}><Icon name="x" size="xs" class="p-i" /></button>
			{/if}
		</span>
	{/each}
	<!-- svelte-ignore a11y_autofocus -->
	<input type="search" {value} {placeholder} {autofocus} aria-label={placeholder} oninput={(e) => onchange(e.currentTarget.value)} onkeydown={keydown} />
	{#if shortcut && !value}<kbd class="p-kbd">{shortcut}</kbd>{/if}
</div>

<style>
	.p-search:focus-within,
	.p-search input:focus-visible {
		outline: none;
	}
	.p-search input {
		font: inherit;
		font-size: var(--text-md);
	}
	.p-search input::-webkit-search-cancel-button {
		display: none;
	}
	.p-token button {
		border: 0;
		padding: 0;
		background: transparent;
	}
</style>
