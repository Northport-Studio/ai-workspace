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

	interface Props {
		/** Oldest first; the parent removes a toast when its timer (2.6 s) runs out. */
		toasts: ToastItem[];
		ondismiss: (id: string) => void;
		onaction?: (id: string) => void;
	}

	let { toasts, ondismiss, onaction }: Props = $props();
</script>

<div use:portal class="pointer-events-none fixed bottom-[80px] left-1/2 z-[70] flex -translate-x-1/2 flex-col items-center gap-[8px]" aria-live="polite">
	{#each toasts as toast (toast.id)}
		<div
			role={toast.tone === "error" ? "alert" : "status"}
			class="pointer-events-auto flex max-w-[min(520px,calc(100vw-32px))] items-center gap-[10px] rounded-[9px] bg-fg px-[14px] py-[9px] text-[12.5px] font-medium text-on-light shadow-toast"
		>
			{#if toast.tone === "error"}<span class="h-[7px] w-[7px] flex-none rounded-full bg-red-solid" aria-hidden="true"></span>{/if}
			<span class="min-w-0">{toast.text}</span>
			{#if toast.action}
				<button type="button" class="flex-none font-semibold text-accent-strong hover:underline" onclick={() => onaction?.(toast.id)}>{toast.action.label}</button>
			{/if}
			<button type="button" aria-label="Dismiss" class="-mr-[6px] flex-none px-[4px] leading-none text-on-light/50 hover:text-on-light" onclick={() => ondismiss(toast.id)}>×</button>
		</div>
	{/each}
</div>
