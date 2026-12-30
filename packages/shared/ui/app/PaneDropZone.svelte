<script lang="ts">
	/*
	 * Where a drag held over split panes lands. `edge`: the half of a pane a new column or row takes, dashed, with its
	 * words in a chip ("Open Spec in a new column on the right"). `between`: the line between two panes with a "+" on
	 * it and its words beside it ("Open Spec in a new pane here"). It only draws; the drag layer places it.
	 */
	import Icon from "../Icon.svelte";

	interface Props {
		kind: "edge" | "between";
		label: string;
		/** Why it cannot land here; drawn in the danger tone instead of the label. */
		refusal?: string | null;
		/** `between`: the line runs between columns (`x`, an upright line) or rows (`y`). */
		axis?: "x" | "y";
		class?: string;
	}

	let { kind, label, refusal = null, axis = "x", class: klass = "" }: Props = $props();
	const words = $derived(refusal ?? label);
</script>

{#if kind === "edge"}
	<div class={["flex h-full w-full items-center justify-center rounded-(--r-3) border-2 border-dashed p-3", refusal ? "border-danger bg-danger-bg/60" : "border-accent-text bg-accent-subtle/70", klass]} data-pane-drop="edge" data-drop-layer={refusal ? "refused" : "takes"}>
		<span role="status" class={["flex max-w-[320px] items-center gap-1.5 rounded-(--r-2) border px-2.5 py-1.5 text-(length:--text-sm)/(--lh) font-medium shadow-overlay", refusal ? "border-danger bg-danger-bg text-danger-text" : "border-line bg-(--panel) text-fg"]}>
			<Icon name={refusal ? "ban" : axis === "y" ? "rows" : "columns"} size={14} class="flex-none" />
			<span class="min-w-0">{words}</span>
		</span>
	</div>
{:else}
	<div class={["relative flex h-full w-full items-center justify-center", klass]} data-pane-drop="between" data-drop-layer={refusal ? "refused" : "takes"}>
		<span class={["absolute", axis === "x" ? "inset-y-0 left-1/2 w-0.5 -translate-x-1/2" : "inset-x-0 top-1/2 h-0.5 -translate-y-1/2", refusal ? "bg-danger" : "bg-accent"]} aria-hidden="true"></span>
		<span class={["relative grid size-7 flex-none place-items-center rounded-full shadow-overlay", refusal ? "bg-danger text-accent-contrast" : "bg-accent text-accent-contrast"]} aria-hidden="true"><Icon name={refusal ? "ban" : "plus"} size={16} /></span>
		<span role="status" class={["absolute top-1/2 left-1/2 mt-6 flex w-max max-w-[280px] -translate-x-1/2 items-center gap-1.5 rounded-(--r-2) border px-2 py-1 text-(length:--text-sm)/(--lh) font-medium shadow-overlay", refusal ? "border-danger bg-danger-bg text-danger-text" : "border-line bg-(--panel) text-fg"]}>
			<span class="min-w-0">{words}</span>
		</span>
	</div>
{/if}
