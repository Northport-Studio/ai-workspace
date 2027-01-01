<script lang="ts">
	// How a page ranks what is on it, with weight, size, colour and space only: no all caps, no letter-spacing.
	import { Button, Icon, Tag } from "@yard/shared/ui";
	import { ALL, PLACES } from "#lib/shell/places.ts";

	// The route contract, one level per row, and the live places split by where they hang.
	const ROUTE = [
		["Org", "/northport", "Who pays and who belongs: people, agents, machines, settings."],
		["Scope", "/northport/GULL", "One project by its key, or every project (all)."],
		["App", "/northport/GULL/items", "A place on the rail: Items, Docs, Files, Runs and the rest."],
		["Object", "/northport/GULL/items/GULL-12", "One thing in the app: an item, a doc, a file, a run."],
	] as const;
	const GROUPS = [
		{ level: "scope", title: "In a scope", hint: "under /[org]/[scope]/", places: PLACES.filter((p) => p.level === "scope") },
		{ level: "org", title: "Org-wide", hint: "under /[org]/, a scope only filters", places: PLACES.filter((p) => p.level === "org") },
	] as const;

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

	<div class="flex flex-col gap-3" data-hierarchy-places>
		<h3 class="m-0 text-(length:--text-lg)/(--lh-tight) font-semibold text-(--text)">Where things live</h3>
		<p class="m-0 max-w-[72ch] text-(length:--text-md)/(--lh) text-(--text-2)">
			Org, then scope, then app, then object: <code class="font-mono">/[org]/[scope]/[app]/[object]</code>. The scope is a project key or <code class="font-mono">all</code>; org-wide apps sit under <code class="font-mono">/[org]/&lt;app&gt;</code>. Drawn from the shell's places (<code class="font-mono">lib/shell/places.ts</code>), in rail order.
		</p>
		<ol class="m-0 flex max-w-[720px] list-none flex-col gap-1 p-0 text-(length:--text-md)/(--lh)" aria-label="Levels of an address" data-hierarchy-route>
			{#each ROUTE as [level, example, what], i (level)}
				<!-- It wraps on a phone (the example and what it is go under the level), never wider than the screen. -->
				<li class="flex flex-wrap items-baseline gap-x-3" style:padding-left={`calc(${i} * var(--s4))`}>
					<span class="w-20 flex-none font-medium text-(--text)">{level}</span>
					<code class="w-72 max-w-full flex-none font-mono text-(length:--text-sm)/(--lh) break-all text-(--text-2)">{example}</code>
					<span class="min-w-[16em] flex-1 text-(--text-2)">{what}</span>
				</li>
			{/each}
		</ol>
		<div class="grid max-w-[960px] gap-4 md:grid-cols-2">
			{#each GROUPS as group (group.level)}
				<section class="p-card" aria-label={group.title} data-hierarchy-level={group.level}>
					<div class="p-card-head">{group.title}<span class="p-c3">{group.places.length} · {group.hint}</span></div>
					<div class="p-list">
						{#each group.places as place (place.id)}
							<div class="p-row" data-hierarchy-place={place.id}>
								<Icon name={place.icon} class="p-i" />
								<span class="p-row-title w-24 flex-none">{place.label}</span>
								<code class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{place.href(group.level === "org" ? ALL : "KEY", "org")}</code>
								{#if place.phone === "tab"}<Tag>Phone tab</Tag>{/if}
								{#if !place.built}<Tag>Not built</Tag>{/if}
							</div>
						{/each}
					</div>
				</section>
			{/each}
		</div>
	</div>
</section>
