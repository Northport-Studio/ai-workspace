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

	const ICON: Record<NonNullable<ToastItem["tone"]>, IconName | null> = { default: null, ok: "check", progress: "loader", error: "circle-x" };
	/** Yard's tones on Pane's toast tones (the icon's colour on the inverted toast). */
	const PANE: Record<NonNullable<ToastItem["tone"]>, string> = { default: "", ok: "success", progress: "info", error: "danger" };
</script>

<!-- Pane's toasts (.p-toasts.center / .p-toast): the inverted strip at the bottom middle, the newest on top. -->
<div use:portal class="p-toasts center" aria-live="polite">
	{#each toasts as toast (toast.id)}
		{@const tone = toast.tone ?? "default"}
		{@const icon = toast.icon ?? ICON[tone]}
		<div
			role={tone === "error" ? "alert" : "status"}
			class={["p-toast", PANE[tone]]}
			data-toast={tone}
			onpointerenter={() => onhold?.(toast.id, "pointer", true)}
			onpointerleave={() => onhold?.(toast.id, "pointer", false)}
			onfocusin={() => onhold?.(toast.id, "focus", true)}
			onfocusout={(event) => leaving(event) && onhold?.(toast.id, "focus", false)}
		>
			{#if icon}<Icon name={icon} class="p-i" label={tone === "error" ? "Error" : undefined} />{/if}
			<span class="p-toast-text">{toast.text}</span>
			{#if toast.action?.keys}<span class="p-shortcut" aria-hidden="true" data-toast-keys>{toast.action.keys}</span>{/if}
			{#if toast.action}
				<button type="button" class="p-toast-action" aria-keyshortcuts={toast.action.ariaKeys} data-toast-action onclick={() => onaction?.(toast.id)}>{#if toast.action.icon}<Icon name={toast.action.icon} class="p-i sm" />{/if}{toast.action.label}</button>
			{/if}
			<button type="button" aria-label="Dismiss" data-tip="Dismiss" class="p-toast-close" onclick={() => ondismiss(toast.id)}><Icon name="x" class="p-i" /></button>
		</div>
	{/each}
</div>

<style>
	.p-toast-action {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
</style>
