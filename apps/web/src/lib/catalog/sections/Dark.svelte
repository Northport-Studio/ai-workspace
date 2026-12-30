<script lang="ts">
	// The dark sheet (F22): the ranked page, then every component sheet, each in `.p-light` beside `.p-dark`.
	// Stories render with their default args, as on their own sections.
	import type { Snippet } from "svelte";
	import type { CatalogSection } from "../registry.ts";
	import { collectStories, type Story } from "../story.ts";
	import Hierarchy from "./Hierarchy.svelte";

	// The sections come in as props: registry.ts imports this sheet, so importing it back would be a cycle (HMR breaks).
	interface Props {
		catalog: CatalogSection[];
		resolveSection: (id: string) => string;
	}

	let { catalog, resolveSection }: Props = $props();

	const THEMES = [
		["p-light", "Light"],
		["p-dark", "Dark"],
	] as const;

	/** Sections drawn by their own component (or this one) are not component sheets. */
	const OWN = new Set(["foundations", "dark", "hierarchy", "logo-marks"]);

	const stories = collectStories();
	const coveredIn = $derived(new Map(catalog.flatMap((s) => s.covers.map((name) => [name, s.id] as const))));
	const sectionOf = (s: Story) => coveredIn.get(s.component) ?? resolveSection(s.section);

	const sheets = $derived(
		catalog
			.filter((s) => !OWN.has(s.id))
			.map((section) => ({ section, stories: stories.filter((s) => sectionOf(s) === section.id) }))
			.filter((s) => s.stories.length > 0),
	);
</script>

{#snippet copy(klass: string, label: string, body: Snippet)}
	<div
		class="{klass} flex min-w-0 flex-col gap-4 rounded-(--r-3) border border-(--line) bg-(--bg) p-4 text-(--text)"
		data-theme-copy={klass === "p-dark" ? "dark" : "light"}
		aria-hidden={klass === "p-dark" ? "true" : undefined}
		inert={klass === "p-dark" ? true : undefined}
	>
		<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{label}</span>
		{@render body()}
	</div>
{/snippet}

<div class="flex min-w-0 flex-col gap-8" data-dark-sheet>
	<div class="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
		{#each THEMES as [klass, label] (klass)}
			{#snippet ranked()}<Hierarchy />{/snippet}
			{@render copy(klass, label, ranked)}
		{/each}
	</div>

	{#each sheets as { section, stories: list } (section.id)}
		<section class="flex min-w-0 flex-col gap-2" data-dark-section={section.id}>
			<h2 class="m-0 text-(length:--text-lg)/(--lh) font-semibold">
				<a href="/design-system?section={section.id}">{section.title}</a>
				<span class="font-normal text-(--text-3)">· {list.length}</span>
			</h2>
			<div class="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
				{#each THEMES as [klass, label] (klass)}
					{#snippet body()}
						{#each list as s (s.title)}
							{@const Render = s.render}
							<div class="flex min-w-0 flex-col gap-1.5" data-component={s.component}>
								<span class="text-(length:--text-xs)/(--lh) text-(--text-3)">{s.title}</span>
								<div class="relative flex min-h-[48px] max-w-full flex-wrap items-center gap-3 overflow-hidden [transform:translateZ(0)]" data-portal-root>
									<Render {...s.args} />
								</div>
							</div>
						{/each}
					{/snippet}
					{@render copy(klass, label, body)}
				{/each}
			</div>
		</section>
	{/each}
</div>
