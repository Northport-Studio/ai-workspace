<script lang="ts">
	import { Button, ButtonGroup, FormGrid, LabelTag, TextField } from "@yard/shared/ui";

	/** Round 3's components Yard lacked (review group A): the button group, the label tag and the compact form grid. */
	let {
		kind = "buttongroup",
		size = "md",
		label = "Remote runs",
		color = "",
	}: { kind?: "buttongroup" | "labeltag" | "formgrid"; size?: "sm" | "md" | "lg"; label?: string; color?: string } = $props();

	// ui-state: the story's chosen range
	let range = $state("week");
	// ui-state: the story's last step
	let stepped = $state("");
	// ui-state: the form's fields
	let name = $state("Skerry");
	let key = $state("SKR");

	const LABELS = [
		{ name: "Bug", color: "#cf3426" }, // tokens-allow: a label's own colour, as people pick it
		{ name: "Remote runs", color: "#2c74d6" }, // tokens-allow: a label's own colour
		{ name: "Design", color: "#8a4fd8" }, // tokens-allow: a label's own colour
		{ name: "Docs", color: "" },
	];
</script>

{#if kind === "buttongroup"}
	<div class="flex flex-wrap items-center gap-4">
		<ButtonGroup
			label="Calendar range"
			{size}
			value={range}
			onpress={(v) => (range = v)}
			items={[
				{ value: "day", label: "Day" },
				{ value: "week", label: "Week" },
				{ value: "month", label: "Month" },
			]}
		/>
		<ButtonGroup
			label="Move through the calendar"
			{size}
			onpress={(v) => (stepped = v)}
			items={[
				{ value: "prev", label: "Previous", icon: "chevron-left", iconOnly: true, keys: "J" },
				{ value: "today", label: "Today", keys: "T" },
				{ value: "next", label: "Next", icon: "chevron-right", iconOnly: true, keys: "K" },
			]}
		/>
		{#if stepped}<span class="p-c3">{stepped}</span>{/if}
	</div>
{:else if kind === "labeltag"}
	<div class="flex flex-wrap items-center gap-2">
		<LabelTag color={color || undefined}>{label}</LabelTag>
		{#each LABELS as tag (tag.name)}<LabelTag color={tag.color || undefined}>{tag.name}</LabelTag>{/each}
	</div>
{:else}
	<form class="p-form" style="max-width: 420px" onsubmit={(e) => e.preventDefault()}>
		<FormGrid>
			<TextField label="Name" value={name} oninput={(v) => (name = v)} />
			<TextField label="Key" value={key} mono oninput={(v) => (key = v)} />
			{#snippet actions()}
				<Button variant="secondary">Cancel</Button>
				<Button variant="primary" type="submit">Create project</Button>
			{/snippet}
		</FormGrid>
	</form>
{/if}
