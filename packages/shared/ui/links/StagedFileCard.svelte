<script lang="ts">
	/*
	 * A file staged in a message's composer: a picture's thumbnail or a type badge (PDF, a table), its name, what it is
	 * (`Pasted · 412 KB`, `4 pages · 1.8 MB`) or how far its upload is (`Uploading · 62%`, with a bar along the
	 * bottom), and Remove. A failed upload says why and offers Retry.
	 */
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		name: string;
		/** What it is: `Pasted · 412 KB`, `CSV · 84 KB`. Replaced by the progress while it goes up. */
		note: string;
		/** A picture of it (an object URL): shown in place of the badge. */
		thumb?: string;
		/** The badge without a picture: `pdf` says PDF, `table` a grid, anything else a file. */
		badge?: "pdf" | "table" | "other";
		/** 0–1 while it goes up. */
		progress?: number;
		/** Why it did not go up. */
		error?: string;
		onremove: () => void;
		onretry?: () => void;
		onopen?: () => void;
	}

	let { name, note, thumb, badge = "other", progress, error, onremove, onretry, onopen }: Props = $props();

	const pending = $derived(progress !== undefined && progress < 1 && !error);
	const percent = $derived(Math.round((progress ?? 0) * 100));
</script>

<div
	class={cx("relative flex w-[212px] max-w-full items-center gap-2 overflow-hidden rounded-control border bg-surface p-1.5 pr-7", error ? "border-danger" : "border-line")}
	data-staged-file={name}
	data-staged-state={error ? "failed" : pending ? "uploading" : "ready"}
>
	<button type="button" class="grid size-10 flex-none place-items-center overflow-hidden rounded bg-surface-hover p-0 text-fg-muted disabled:cursor-default" disabled={!onopen} aria-label={onopen ? `Preview ${name}` : undefined} tabindex={onopen ? 0 : -1} onclick={() => onopen?.()}>
		{#if thumb}
			<img class="size-full object-cover" src={thumb} alt="" draggable="false" />
		{:else if badge === "pdf"}
			<span class="text-small font-bold text-danger-text">PDF</span>
		{:else if badge === "table"}
			<Icon name="table" size={18} />
		{:else}
			<Icon name="file" size={18} />
		{/if}
	</button>
	<span class="min-w-0 flex-1">
		<span class="block truncate text-small font-medium text-fg" title={name}>{name}</span>
		<span class={cx("block truncate text-small", error ? "text-danger-text" : "text-fg-muted")} data-staged-note>{error ?? (pending ? `Uploading · ${percent}%` : note)}</span>
	</span>
	{#if error && onretry}
		<button type="button" class="flex-none rounded-control px-1 text-small font-medium text-danger-text hover:bg-surface-hover" onclick={onretry} data-staged-retry>Retry</button>
	{/if}
	<button type="button" aria-label="Remove {name}" title="Remove" class="absolute right-1 top-1 grid size-5 place-items-center rounded-control text-fg-muted hover:bg-surface-hover hover:text-fg" onclick={onremove} data-staged-remove><Icon name="close" size={12} /></button>
	{#if pending}
		<span class="absolute inset-x-0 bottom-0 h-1 bg-surface-active" role="progressbar" aria-label="Uploading {name}" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><span class="block h-full bg-accent" style="width:{percent}%"></span></span>
	{/if}
</div>
