<script lang="ts">
	import { onMount, type Snippet } from "svelte";
	import { portal } from "./anchor.ts";
	import { focusables, isTopmost, registerDialog, trapTab } from "./dialog-stack.ts";

	interface Props {
		/** Maximum width of the content in pixels (the 1px border sits outside it, as in the design): 460 confirm, 520 share/settings, 560 new workspace, 600 create spec. */
		width?: number;
		label: string;
		/** Fixed height in pixels (never more than the window) for a dialog whose content changes, such as tabbed settings: 620. Omit to fit the content. */
		height?: number;
		/** On a phone (below 640px) the dialog fills the window instead of floating over it. */
		sheet?: boolean;
		/** Clicking the scrim or pressing Escape calls this. Omit to make the dialog modal-only. */
		onclose?: () => void;
		children: Snippet;
	}

	let { width = 520, height, sheet = false, label, onclose, children }: Props = $props();

	let panel = $state<HTMLDivElement>();

	onMount(() => {
		const entry = registerDialog();
		const previous = document.activeElement as HTMLElement | null;
		queueMicrotask(() => (panel ? (focusables(panel)[0] ?? panel).focus() : undefined));
		const onKey = (event: KeyboardEvent) => {
			if (!isTopmost(entry.id) || !panel) return;
			if (event.key === "Escape") {
				event.stopPropagation();
				onclose?.();
			} else {
				trapTab(event, panel);
			}
		};
		document.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("keydown", onKey, true);
			entry.release();
			previous?.focus?.();
		};
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div use:portal class={["fixed inset-0 z-50 flex items-center justify-center bg-scrim p-[24px]", sheet && "max-sm:p-0"]} onclick={() => onclose?.()}>
	<div
		bind:this={panel}
		role="dialog"
		aria-modal="true"
		aria-label={label}
		tabindex="-1"
		class={[
			"box-content flex max-h-full w-full flex-col overflow-hidden rounded-[14px] border border-line-2 bg-surface-2 text-fg shadow-dialog outline-none",
			sheet && "max-sm:box-border max-sm:!h-full max-sm:!max-w-none max-sm:rounded-none max-sm:border-0",
		]}
		style="max-width:{width}px{height ? `;height:${height}px` : ''}"
		onclick={(e) => e.stopPropagation()}
	>
		{@render children()}
	</div>
</div>
