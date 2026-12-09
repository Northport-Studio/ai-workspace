<script lang="ts">
	/*
	 * Studio: the workspace's content. Pipeline (Worth showing, In the works, the Showcase setting), Videos (each with
	 * its outputs), Templates, Library (clips with where they came from, the voice library) and the Design brief.
	 * ✦ Suggestions (closed until asked for) and Ask Studio agent put a prompt on the chat's composer.
	 */
	import { Banner, Button, Icon, PageHeader, Popover, Segmented, Spinner } from "@yard/shared/ui";
	import { STUDIO_TABS, isStudioTab } from "./studio.ts";
	import type { StudioState } from "./studio.svelte.ts";
	import StudioPipeline from "./StudioPipeline.svelte";
	import StudioVideos from "./StudioVideos.svelte";
	import StudioTemplates from "./StudioTemplates.svelte";
	import StudioLibrary from "./StudioLibrary.svelte";
	import StudioBrief from "./StudioBrief.svelte";

	interface Props {
		studio: StudioState;
		/** `/:org/w/:workspace`, for the links to projects. */
		base: string;
	}

	let { studio, base }: Props = $props();

	let suggestAnchor = $state<HTMLElement | null>(null); // ui-state: the ✦ Suggestions button, the popover hangs from it
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="studio">
	<PageHeader variant="bar" bold title="Studio" description="Videos, clips and posts about what you make">
		{#snippet action()}
			<span bind:this={suggestAnchor} class="inline-flex">
				<Button variant="secondary" size="sm" onclick={() => studio.toggleSuggestions()}><span class="inline-flex items-center gap-1.5" data-studio-suggest aria-expanded={studio.suggestionsOpen}>✦ Suggestions</span></Button>
			</span>
			<Button variant="secondary" size="sm" onclick={() => studio.useSuggestion({ id: "ask", label: "", prompt: "" })}><span class="inline-flex items-center gap-1.5" data-studio-ask><Icon name="chat" size={14} />Ask Studio agent</span></Button>
		{/snippet}
	</PageHeader>

	{#if studio.suggestionsOpen}
		<Popover anchor={suggestAnchor} placement="bottom-end" width={340} padding={8} label="Suggestions" onclose={() => studio.toggleSuggestions(false)}>
			<ul class="m-0 flex list-none flex-col p-0" data-studio-suggestions>
				{#each studio.suggestions as s (s.id)}
					<li>
						<button type="button" class="w-full rounded-control border-none bg-transparent px-3 py-2 text-left text-body text-fg hover:bg-surface-hover" data-studio-suggestion={s.id} onclick={() => studio.useSuggestion(s)}>{s.label}</button>
					</li>
				{/each}
			</ul>
		</Popover>
	{/if}

	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-10 pb-16 pt-8 max-sm:px-4 max-sm:pt-4">
			<Segmented items={STUDIO_TABS} value={studio.tab} role="tabs" label="Studio" onchange={(v) => isStudioTab(v) && studio.setTab(v)} data-studio-tabs="" />

			{#if studio.error && !studio.loaded}
				<Banner tone="red">{studio.error}</Banner>
			{:else if !studio.loaded}
				<div class="flex justify-center py-6"><Spinner size={14} /></div>
			{:else}
				{#if studio.error}<Banner tone="amber">{studio.error}</Banner>{/if}
				{#if studio.tab === "pipeline"}
					<StudioPipeline {studio} {base} />
				{:else if studio.tab === "videos"}
					<StudioVideos {studio} />
				{:else if studio.tab === "templates"}
					<StudioTemplates {studio} />
				{:else if studio.tab === "library"}
					<StudioLibrary {studio} />
				{:else}
					<StudioBrief {studio} />
				{/if}
			{/if}
		</div>
	</div>
</div>
