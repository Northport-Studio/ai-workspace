<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface ToastItem {
		id: string;
		/** One short sentence: what happened ("Bulk bar added to the context of Bulk select for assets."). */
		text: string;
		/** `ok` something was done (a tick), `progress` something started (a still loader), `error` it failed. */
		tone?: "default" | "ok" | "progress" | "error";
		/** Instead of the tone's icon. */
		icon?: IconName;
		/** Inline action button, e.g. Undo or Open: an icon before its label, and the keys that press it too ("⌘Z", for `aria-keyshortcuts` "Meta+Z"). */
		action?: { label: string; icon?: IconName; keys?: string; ariaKeys?: string };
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
		/** The pointer (or focus) came to a toast (true) or left it (false): the parent holds its timer meanwhile. */
		onhold?: (id: string, by: "pointer" | "focus", held: boolean) => void;
	}

	let { toasts, ondismiss, onaction, onhold }: Props = $props();

	/** Focus left the toast, not only moved inside it. */
	const leaving = (event: FocusEvent) => !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null);

	const ICON: Record<NonNullable<ToastItem["tone"]>, IconName | null> = { default: null, ok: "check", progress: "loader", error: "x-circle" };
</script>

<div use:portal class="pointer-events-none fixed bottom-20 left-1/2 z-[70] flex -translate-x-1/2 flex-col items-center gap-2" aria-live="polite">
	{#each toasts as toast (toast.id)}
		{@const icon = toast.icon ?? ICON[toast.tone ?? "default"]}
		<!-- Fades in and rises 4px over 120ms; leaves at once. -->
		<div
			role={toast.tone === "error" ? "alert" : "status"}
			class="pointer-events-auto flex min-h-12 max-w-[min(520px,calc(100vw-32px))] animate-rise-in items-center gap-3 rounded-panel border border-line-overlay bg-surface py-1.5 pr-1.5 pl-4 text-small text-fg shadow-overlay"
			data-toast={toast.tone ?? "default"}
			onpointerenter={() => onhold?.(toast.id, "pointer", true)}
			onpointerleave={() => onhold?.(toast.id, "pointer", false)}
			onfocusin={() => onhold?.(toast.id, "focus", true)}
			onfocusout={(event) => leaving(event) && onhold?.(toast.id, "focus", false)}
		>
			{#if icon}<Icon name={icon} size={16} class={toast.tone === "error" ? "flex-none text-danger-text" : "flex-none"} label={toast.tone === "error" ? "Error" : undefined} />{/if}
			<span class="min-w-0">{toast.text}</span>
			{#if toast.action?.keys}<span class="flex-none text-small text-fg-muted" aria-hidden="true" data-toast-keys>{toast.action.keys}</span>{/if}
			{#if toast.action}
				<button type="button" class="inline-flex h-8 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 font-medium text-fg transition-colors hovered:bg-surface-hover pressed:border-gray-9 pressed:bg-surface-active" aria-keyshortcuts={toast.action.ariaKeys} data-toast-action onclick={() => onaction?.(toast.id)}>{#if toast.action.icon}<Icon name={toast.action.icon} size={16} />{/if}{toast.action.label}</button>
			{/if}
			<button type="button" aria-label="Dismiss" data-tip="Dismiss" class="grid h-8 w-8 flex-none place-items-center rounded-control text-fg-muted transition-colors hovered:bg-surface-hover hovered:text-fg pressed:bg-surface-active" onclick={() => ondismiss(toast.id)}><Icon name="close" size={16} /></button>
		</div>
	{/each}
</div>
