<script lang="ts">
	/*
	 * A picture attached to a draft (a message, a comment), shown as itself: the picture `object-cover` in a rounded
	 * tile that opens it large, a play badge for a video's first frame, the upload's progress along the bottom, a
	 * danger border with Retry when it did not go up, and remove in the corner.
	 */
	import Icon from "../../Icon.svelte";
	import { cx } from "../../cx.ts";

	interface Props {
		name: string;
		thumb: string;
		/** A video's first frame: it wears a play badge. */
		video?: boolean;
		/** 0–1 while the file goes up. */
		progress?: number;
		/** Why it did not go up. */
		error?: string;
		/** 64 px in a composer, 48 px in a comment. */
		size?: "md" | "sm";
		onopen: () => void;
		onremove?: () => void;
		onretry?: () => void;
		/** The browser could not draw the picture (HEIC): the caller shows a chip instead. */
		onbroken?: () => void;
		/** `data-*` attributes for tests. */
		[key: `data-${string}`]: string | undefined;
	}

	let { name, thumb, video = false, progress, error, size = "md", onopen, onremove, onretry, onbroken, ...data }: Props = $props();

	const pending = $derived(progress !== undefined && progress < 1 && !error);
	const percent = $derived(Math.round((progress ?? 0) * 100));
</script>

<div
	class={cx("relative flex-none overflow-hidden rounded-control border bg-bg", size === "md" ? "size-16" : "size-12", error ? "border-danger" : "border-line")}
	data-attachment-tile={video ? "video" : "image"}
	data-attachment-state={error ? "failed" : pending ? "uploading" : "ready"}
	{...data}
>
	<button type="button" aria-label="Preview {name}" title={error ? `${name}: ${error}` : name} onclick={onopen} class="block size-full cursor-zoom-in border-none bg-transparent p-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus">
		<img src={thumb} alt="" draggable="false" onerror={() => onbroken?.()} class={cx("block size-full object-cover transition-opacity duration-150", (pending || error) && "opacity-60")} />
	</button>
	{#if video}
		<span class="pointer-events-none absolute bottom-1 left-1 grid size-5 place-items-center rounded-full bg-scrim text-accent-contrast" data-attachment-play><Icon name="play" size={10} /></span>
	{/if}
	{#if onremove}
		<button
			type="button"
			aria-label="Remove {name}"
			onclick={onremove}
			class="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full border border-line bg-surface p-0 text-fg opacity-90 transition-opacity duration-150 hover:bg-surface-hover hover:opacity-100 focus-visible:opacity-100"
		><Icon name="close" size={12} /></button>
	{/if}
	{#if error && onretry}
		<button type="button" class="absolute inset-x-0.5 bottom-0.5 rounded-control border-none bg-danger-bg px-1 py-0 text-small font-medium text-danger-text hover:bg-surface-hover" data-attachment-retry onclick={onretry}>Retry</button>
	{/if}
	{#if pending}
		<span class="absolute bottom-0 left-0 h-[2px] bg-info" style="width:{percent}%" role="progressbar" aria-label="Uploading {name}" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}></span>
	{/if}
</div>
