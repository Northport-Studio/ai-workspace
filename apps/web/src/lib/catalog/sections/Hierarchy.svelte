<script lang="ts">
	// How a page ranks what is on it, with weight, size, colour and space only: no all caps, no letter-spacing.
	import { Button, Tag } from "@yard/shared/ui";

	const LEVELS = [
		["Title", "text-h1 font-semibold text-fg", "One per page: what this page is."],
		["Section", "text-h3 font-semibold text-fg", "Groups on the page."],
		["Label", "text-(length:--text-md)/(--lh) font-medium text-fg", "A row's name, a field's label, a tab."],
		["Body", "text-(length:--text-md)/(--lh) text-fg", "What a person reads."],
		["Secondary", "text-(length:--text-sm)/(--lh) text-(--text-2)", "Meta: times, counts, paths."],
		["Hint", "text-(length:--text-sm)/(--lh) text-(--text-2) opacity-80", "The least: placeholders, notes under a field."],
	] as const;
	const RULES = [
		"Weight before size: 600 for headings and the current place, 500 for labels, 400 for text.",
		"Colour ranks text: --text, then --text-2, then --text-3. Never accent for emphasis.",
		"Space groups: 4px inside a control, 8 to 12px between rows, 24 to 32px between sections.",
		"One primary button per view. The rest are secondary or ghost.",
		"Hairlines only where they separate meaning; shadows only on what floats.",
	] as const;
</script>

<section class="flex flex-col gap-8">
	<div class="flex flex-col gap-3" data-hierarchy-levels>
		<h3 class="m-0 text-h3 font-semibold text-fg">Levels</h3>
		<div class="flex flex-col gap-3 rounded-(--r-3) border border-line bg-(--panel) p-4">
			{#each LEVELS as [name, klass, use] (name)}
				<div class="flex flex-col gap-0.5 border-b border-line pb-3 last:border-b-0 last:pb-0 md:flex-row md:items-baseline md:gap-6">
					<span class="w-40 flex-none font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{name}</span>
					<span class="min-w-0 {klass}">{use}</span>
				</div>
			{/each}
		</div>
	</div>

	<div class="flex flex-col gap-3">
		<h3 class="m-0 text-h3 font-semibold text-fg">A page, ranked</h3>
		<div class="flex max-w-[720px] flex-col gap-6 rounded-(--r-3) border border-line bg-bg p-6">
			<div class="flex flex-wrap items-baseline justify-between gap-3">
				<div class="flex flex-col gap-1">
					<span class="text-h1 font-semibold text-fg">Bulk select</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">northport/design-system, updated 2h ago</span>
				</div>
				<div class="flex gap-2"><Button variant="secondary">Share</Button><Button variant="primary">Start work</Button></div>
			</div>
			<div class="flex flex-col gap-2">
				<span class="text-h3 font-semibold text-fg">Criteria</span>
				{#each ["Shift+click selects a range", "Mod+A selects every row", "The bulk bar names the count"] as row (row)}
					<div class="flex items-center justify-between gap-3 border-t border-line pt-2">
						<span class="text-(length:--text-md)/(--lh) font-medium text-fg">{row}</span>
						<Tag>Open</Tag>
					</div>
				{/each}
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2) opacity-80">Criteria come from the spec.</span>
			</div>
		</div>
	</div>

	<div class="flex flex-col gap-3">
		<h3 class="m-0 text-h3 font-semibold text-fg">Rules</h3>
		<ol class="m-0 grid max-w-[960px] list-decimal gap-2 pl-6 text-(length:--text-md)/(--lh) text-fg">
			{#each RULES as rule (rule)}<li>{rule}</li>{/each}
		</ol>
	</div>
</section>
