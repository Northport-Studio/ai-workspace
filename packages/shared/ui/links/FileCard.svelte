<script lang="ts">
	/*
	 * A file sent in a message that is not a picture: a type badge (PDF, a table for a CSV), its name, what it is
	 * (`PDF · 12 pages · 6.4 MB`), and Preview, Use in (the caller's menu) and Download.
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import Button from "../Button.svelte";

	interface Props {
		name: string;
		/** `PDF · 12 pages · 6.4 MB`; empty while it is read. */
		note: string;
		badge?: "pdf" | "table" | "other";
		/** Where Preview opens it. */
		href: string;
		/** Where Download fetches it. */
		download: string;
		/** The Use in menu. */
		use?: Snippet;
		onpreview?: (event: MouseEvent) => void;
		/** `data-*` attributes (the drag source, tests). */
		[key: `data-${string}`]: string | undefined;
	}

	let { name, note, badge = "other", href, download, use, onpreview, ...data }: Props = $props();
</script>

<div class="flex w-full max-w-[440px] items-center gap-3 rounded-(--r-2) border border-line bg-(--panel) p-2" data-file-card={badge} {...data}>
	<span class="grid size-12 flex-none place-items-center rounded bg-(--hover) text-(--text-2)" aria-hidden="true">
		{#if badge === "pdf"}<span class="text-(length:--text-sm)/(--lh) font-bold text-danger-text">PDF</span>{:else if badge === "table"}<Icon name="table" size={18} />{:else}<Icon name="file" size={18} />{/if}
	</span>
	<span class="min-w-0 flex-1">
		<span class="block truncate text-(length:--text-md)/(--lh) font-medium text-fg" title={name}>{name}</span>
		<span class="block truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-file-note>{note}</span>
	</span>
	<span class="flex flex-none items-center gap-1">
		<Button variant="secondary" size="xs" {href} onclick={onpreview}>Preview</Button>
		{#if use}{@render use()}{/if}
		<a class="grid size-6 place-items-center rounded-(--r-2) text-(--text-2) hover:bg-(--hover) hover:text-fg" href={download} download={name} aria-label="Download {name}" title="Download"><Icon name="download" size={14} /></a>
	</span>
</div>
