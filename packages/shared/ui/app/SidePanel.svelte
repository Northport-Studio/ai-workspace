<script lang="ts">
	/*
	 * A panel over the right side of the page, opened from the frame (the Runners pill): a header with its title, one
	 * sentence and a close button, the content scrolling below, and a foot. Light work surface, like a dialog. Below
	 * 640px it takes the whole width. It closes on the scrim, Escape and the close button; the focus stays inside it
	 * while it is open and goes back to where it was when it closes.
	 */
	import { onMount, type Snippet } from "svelte";
	import { portal } from "../anchor.ts";
	import { dialogZ, focusables, isTopmost, onDialogsChange, registerDialog, trapTab } from "../dialog-stack.ts";
	import IconButton from "../IconButton.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** The title in the header, and the panel's accessible name. */
		title: string;
		/** One sentence under the title. */
		description?: string;
		onclose: () => void;
		children: Snippet;
		/** The foot: the panel's main action. */
		foot?: Snippet;
		/** `data-*` attributes for the panel, for tests. */
		data?: Record<string, string>;
	}

	let { title, description, onclose, children, foot, data = {} }: Props = $props();

	let panel = $state<HTMLDivElement>();
	let z = $state(50);

	onMount(() => {
		const entry = registerDialog();
		z = dialogZ(entry.id);
		const unsubscribe = onDialogsChange(() => (z = dialogZ(entry.id)));
		const previous = document.activeElement as HTMLElement | null;
		queueMicrotask(() => (panel ? (focusables(panel)[0] ?? panel).focus() : undefined));
		const onKey = (event: KeyboardEvent) => {
			if (!isTopmost(entry.id) || !panel) return;
			if (event.key === "Escape") {
				event.stopPropagation();
				onclose();
			} else trapTab(event, panel);
		};
		document.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("keydown", onKey, true);
			unsubscribe();
			entry.release();
			previous?.focus?.();
		};
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div use:portal={true} class="fixed inset-0 bg-scrim" style="z-index:{z}" data-side-panel-scrim onclick={onclose}>
	<div
		bind:this={panel}
		role="dialog"
		aria-modal="true"
		aria-label={title}
		tabindex="-1"
		class="absolute bottom-2 right-2 top-2 flex w-[min(480px,calc(100vw-16px))] flex-col overflow-hidden rounded-(--r-3) border border-line-overlay bg-(--panel) text-fg shadow-overlay outline-none max-sm:bottom-0 max-sm:right-0 max-sm:top-0 max-sm:w-full max-sm:rounded-none max-sm:pb-[var(--safe-bottom)] max-sm:pt-[var(--safe-top)]"
		data-side-panel
		{...data}
		onclick={(event) => event.stopPropagation()}
	>
		<header class="flex flex-none items-start gap-3 border-b border-line px-5 pb-3 pt-4">
			<div class="flex min-w-0 flex-1 flex-col gap-1">
				<h2 class="m-0 text-h3 font-semibold">{title}</h2>
				{#if description}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{description}</p>{/if}
			</div>
			<IconButton label="Close" size={32} variant="bare" onclick={onclose}><Icon name="x" size={16} /></IconButton>
		</header>
		<div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
			{@render children()}
		</div>
		{#if foot}<footer class="flex flex-none items-center gap-2 border-t border-line px-4 py-3">{@render foot()}</footer>{/if}
	</div>
</div>
