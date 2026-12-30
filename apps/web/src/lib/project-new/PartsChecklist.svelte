<script lang="ts">
	/* "What the project has" (plan O5): one tick per part, two columns. Stateless: the ticked parts come in. */
	import { PROJECT_PARTS, type ProjectPart } from "@yard/shared/contract";
	import { Icon } from "@yard/shared/ui";
	import { PARTS } from "./new-project.ts";

	interface Props {
		parts: ProjectPart[];
		/** A line beside a part, such as what the template puts in it. */
		notes?: Partial<Record<ProjectPart, string>>;
		/** Where the ticks come from: "from the template" or "a blank project". */
		source: string;
		onchange: (part: ProjectPart, on: boolean) => void;
	}

	let { parts, notes = {}, source, onchange }: Props = $props();
</script>

<section class="p-formsec" aria-label="What the project has" data-new-project-parts>
	<div class="p-formsec-head"><Icon name="layout-grid" class="p-i" />What the project has<small>{source}, change any time</small></div>
	<div class="p-partgrid">
		{#each PROJECT_PARTS as part (part)}
			<label class="p-check">
				<input type="checkbox" checked={parts.includes(part)} onchange={(e) => onchange(part, e.currentTarget.checked)} data-part={part} />
				<span class={["p-box", parts.includes(part) && "on"]}></span>
				<Icon name={PARTS[part].icon} class="p-i" />{PARTS[part].label}
				{#if notes[part]}<span class="p-c3">{notes[part]}</span>{/if}
			</label>
		{/each}
	</div>
</section>
