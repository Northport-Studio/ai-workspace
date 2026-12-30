<script lang="ts">
	import { AskPanel, LookingAtRow, type LookingAtChip } from "@yard/shared/ui";

	/** The Ask panel (W39): what it is looking at, the question and the answer, and Open in Chat. */
	let { part = "panel", answered = true }: { part?: "panel" | "row"; answered?: boolean } = $props();

	// ui-state: the story's chips as they are dropped and restored
	let chips = $state<LookingAtChip[]>([
		{ ref: "item:ENG-12", label: "ENG-12", id: "ENG-12" },
		{ ref: "file:docs/plan.md", label: "plan.md" },
	]);
	const drop = (ref: string) => (chips = chips.map((c) => (c.ref === ref ? { ...c, dropped: true } : c)));
	const restore = (ref: string) => (chips = chips.map((c) => (c.ref === ref ? { ...c, dropped: false } : c)));
	const lines = $derived(answered ? [{ id: "1", agent: false, who: "Ada Lind", text: "What is left on this?" }, { id: "2", agent: true, who: "Claude", text: "Two things: the retry test and the docs note." }] : []);
</script>

{#if part === "row"}
	<div style="width: 380px">
		<LookingAtRow {chips} ondrop={drop} onrestore={restore} />
	</div>
{:else}
	<!-- The panel as it sits in the right panel: its own ground and edge, the composer at the bottom. -->
	<div style="width: 380px; height: 560px; display: flex; flex-direction: column; background: var(--bg); border: 1px solid var(--line); border-radius: var(--r-3); overflow: hidden">
		<AskPanel agent="claude" {chips} {lines} canOpen={answered} ondrop={drop} onrestore={restore} />
	</div>
{/if}
