<script lang="ts" module>
	export interface ToastItem {
		id: string;
		text: string;
		tone?: "default" | "error";
		/** Inline action button, e.g. Undo. */
		action?: { label: string };
	}
</script>

<script lang="ts">
	import { portal } from "../anchor.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		/** Oldest first; the parent removes a toast when its timer (2.6 s) runs out. */
		toasts: ToastItem[];
		ondismiss: (id: string) => void;
		onaction?: (id: string) => void;
	}

	let { toasts, ondismiss, onaction }: Props = $props();
</script>

<div use:portal class="pointer-events-none fixed bottom-20 left-1/2 z-[70] flex -translate-x-1/2 flex-col items-center gap-2" aria-live="polite">
	{#each toasts as toast (toast.id)}
		<div
			role={toast.tone === "error" ? "alert" : "status"}
			class="pointer-events-auto flex min-h-11 max-w-[min(520px,calc(100vw-32px))] items-center gap-3 rounded-panel border border-line bg-surface py-1.5 pr-1.5 pl-4 text-body text-fg shadow-overlay"
		>
			{#if toast.tone === "error"}<Icon name="x-circle" size={16} class="flex-none text-danger-text" label="Error" />{/if}
			<span class="min-w-0">{toast.text}</span>
			{#if toast.action}
				<button type="button" class="h-8 flex-none rounded-control px-2 font-medium text-accent-text hover:bg-surface-hover" onclick={() => onaction?.(toast.id)}>{toast.action.label}</button>
			{/if}
			<button type="button" aria-label="Dismiss" class="grid h-8 w-8 flex-none place-items-center rounded-control text-fg-muted hover:bg-surface-hover hover:text-fg" onclick={() => ondismiss(toast.id)}><Icon name="close" size={16} /></button>
		</div>
	{/each}
</div>
