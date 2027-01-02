<script lang="ts">
	import { LookingAtRow, type LookingAtChip } from "@yard/shared/ui";

	/** What Ask is looking at (W39): a chip is dropped for the next question, and put back. */
	// ui-state: the story's chips as they are dropped and restored
	let chips = $state<LookingAtChip[]>([
		{ ref: "item:ENG-12", label: "ENG-12", id: "ENG-12" },
		{ ref: "file:docs/plan.md", label: "plan.md" },
	]);
	const mark = (ref: string, dropped: boolean) => (chips = chips.map((c) => (c.ref === ref ? { ...c, dropped } : c)));
</script>

<div style="width: 380px">
	<LookingAtRow {chips} ondrop={(ref) => mark(ref, true)} onrestore={(ref) => mark(ref, false)} />
</div>
