<script lang="ts" module>
	import type { ToastTone } from "./Toast.svelte";

	export interface ToastEntry {
		id: string;
		title: string;
		tone?: ToastTone;
		action?: { label: string; keys?: string };
	}
</script>

<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "../cx.ts";
	import Toast from "./Toast.svelte";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "class"> {
		/** Oldest first. The parent owns the list and its timers: this only draws it. */
		toasts: ToastEntry[];
		ondismiss: (id: string) => void;
		onaction?: (id: string) => void;
		/** `center`: at the bottom middle; `static`: in the page flow (the catalog). */
		placement?: "left" | "center" | "static";
		class?: string;
	}

	let { toasts, ondismiss, onaction, placement = "left", class: klass = "", ...rest }: Props = $props();
</script>

<div {...rest} class={cx("p-toasts", placement !== "left" && placement, klass)} aria-live="polite">
	{#each toasts as t (t.id)}
		<Toast
			tone={t.tone}
			title={t.title}
			action={t.action ? { ...t.action, onpress: () => onaction?.(t.id) } : undefined}
			ondismiss={() => ondismiss(t.id)}
		/>
	{/each}
</div>
