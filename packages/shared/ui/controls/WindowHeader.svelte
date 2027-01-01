<script lang="ts">
	import type { Snippet } from "svelte";
	import { getContext, onMount } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import { DIALOG_TITLE, type DialogTitle } from "../Modal.svelte";
	import Tag from "../Tag.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		/** What the window shows, in one line: the file's or picture's name, the note's title. Names the window. */
		title: string;
		/** A quieter second line: where it is (`uploads/`, `northport/atlas · main`), monospaced; or a line of its own (a commit's author, time and counts). */
		subtitle?: string | Snippet;
		/** An icon before the title (a file, an image). */
		icon?: IconName;
		/** A kind label before the title, in sentence case: Note, Repository. */
		tag?: string;
		/** The title is a path or file name: monospaced. */
		monoTitle?: boolean;
		/** `lg`: a phone's full-screen view, with a 44px close. */
		size?: "md" | "lg";
		/** Room at the left and right edges for buttons the page lays over the corners (a phone's full view). */
		insetLeft?: string;
		insetRight?: string;
		/** Buttons and states between the title and Close: Preview/Edit, Save, zoom, Open in Files. */
		tools?: Snippet;
		/** The close button; omit for a window the page closes another way. */
		onclose?: () => void;
		/** `data-*` attributes for the title element, for tests. */
		titleData?: Record<string, string>;
		/** `data-*` attributes for the subtitle element, for tests. */
		subtitleData?: Record<string, string>;
	}

	let { title, subtitle, icon, tag, monoTitle = false, size = "md", insetLeft, insetRight, tools, onclose, titleData = {}, subtitleData = {} }: Props = $props();

	/** The surrounding `Modal` is named by this title (`aria-labelledby`), as with `DialogHeader`. */
	const dialog = getContext<DialogTitle | undefined>(DIALOG_TITLE);
	const uid = $props.id();
	const id = $derived(dialog?.id ?? `${uid}-title`);
	onMount(() => {
		if (!dialog) return;
		dialog.present = true;
		return () => (dialog.present = false);
	});
</script>

<!-- The header of a window over the page (a file, a picture, an expanded block, a diff): what it is, its tools and Close. A draggable `Modal` moves by it. -->
<header
	data-window-handle
	data-window-header
	class={cx("flex flex-none items-center gap-2 border-b border-line max-sm:flex-wrap", size === "lg" ? "min-h-14 py-1.5" : "min-h-12 py-1.5")}
	style="padding-left:calc(16px + {insetLeft ?? '0px'});padding-right:calc(8px + {insetRight ?? '0px'})"
>
	{#if icon}<Icon name={icon} size={18} class="flex-none text-(--text-2)" />{/if}
	{#if tag}<Tag>{tag}</Tag>{/if}
	<div class="flex min-w-0 flex-1 flex-col">
		<h2 {id} class={cx("m-0 truncate text-(length:--text-md)/(--lh) font-semibold text-fg", monoTitle && "font-mono")} title={title} {...titleData}>{title}</h2>
		{#if typeof subtitle === "string"}<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" title={subtitle} {...subtitleData}>{subtitle}</span>
		{:else if subtitle}<div class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-(length:--text-sm)/(--lh) text-(--text-2)" {...subtitleData}>{@render subtitle()}</div>{/if}
	</div>
	{#if tools}{@render tools()}{/if}
	{#if onclose}
		<span class="flex flex-none" data-window-close><IconButton label="Close (Esc)" size={size === "lg" ? 44 : undefined} onclick={onclose}><Icon name="x" size={size === "lg" ? 20 : 16} /></IconButton></span>
	{/if}
</header>
