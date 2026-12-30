<script lang="ts">
	import { ToastHost, type ToastEntry, type ToastItem } from "@yard/shared/ui";

	/**
	 * The shell's toasts (plan F44, Pane's `ToastHost`): the queue's shown ones (at most three). Their time stands
	 * still while the pointer is over them or focus is inside, so a "View" or "Undo" can be reached.
	 */
	interface Props {
		toasts: readonly ToastItem[];
		ondismiss: (id: string) => void;
		onaction: (id: string) => void;
		onhold: (id: string, by: "pointer" | "focus", held: boolean) => void;
	}

	let { toasts, ondismiss, onaction, onhold }: Props = $props();

	const entries: ToastEntry[] = $derived(toasts.map((t) => ({ id: t.id, title: t.text, tone: t.tone === "error" ? "danger" : "neutral", ...(t.action ? { action: { label: t.action.label, keys: t.action.keys } } : {}) })));

	function hold(by: "pointer" | "focus", held: boolean) {
		for (const t of toasts) onhold(t.id, by, held);
	}
</script>

<ToastHost
	toasts={entries}
	{ondismiss}
	{onaction}
	data-shell="toasts"
	onpointerenter={() => hold("pointer", true)}
	onpointerleave={() => hold("pointer", false)}
	onfocusin={() => hold("focus", true)}
	onfocusout={(e) => {
		if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) hold("focus", false);
	}}
/>
