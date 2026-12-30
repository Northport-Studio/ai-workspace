<script lang="ts">
	/*
	 * "Export" over something that reads as Markdown (a doc, a note, a Markdown file, a report): a button that opens a
	 * menu with its text as a `.md` file, or the page as a PDF. What each does is the caller's.
	 */
	import Button, { type ButtonVariant } from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Menu from "./Menu.svelte";
	import MenuItem from "./MenuItem.svelte";

	interface Props {
		/** Saves the text as a `.md` file. */
		onmarkdown: () => void;
		/** Opens the print dialog on the rendered page, to save it as a PDF. */
		onpdf: () => void;
		variant?: ButtonVariant;
		disabled?: boolean;
		/** Only the icon, for a tight bar; the name stays for assistive tech. */
		compact?: boolean;
	}

	let { onmarkdown, onpdf, variant = "ghost", disabled = false, compact = false }: Props = $props();

	let anchor = $state<HTMLElement | null>(null);
	let open = $state(false);
</script>

<span bind:this={anchor} class="inline-flex flex-none font-sans" data-export-menu>
	<Button {variant} size="sm" {disabled} label="Export" title="Export as Markdown or PDF" haspopup="menu" expanded={open} onclick={() => (open = !open)}>
		<Icon name="download" size={16} class="flex-none text-(--text-2)" />{#if !compact}Export{/if}
	</Button>
</span>
{#if open && anchor}
	<Menu {anchor} placement="bottom-end" width={200} label="Export" onclose={() => (open = false)}>
		<MenuItem onselect={onmarkdown}>Markdown (.md)</MenuItem>
		<MenuItem onselect={onpdf}>PDF</MenuItem>
	</Menu>
{/if}
