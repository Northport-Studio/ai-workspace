<script lang="ts">
	/*
	 * Studio: the workspace's content, with the Studio agent docked at the right. The head (Content studio, the
	 * Showcase setting, ✦ Suggestions, + New video), a line on what the tab is, the tabs with their counts (Pipeline,
	 * Videos, Templates, Library, Design brief), and at the bottom where it lives and how much is in it.
	 */
	import { Banner, Button, Popover, Segmented, Spinner, Tabs, Toggle } from "@yard/shared/ui";
	import PageWithChat from "@yard/web/lib/workspace/PageWithChat.svelte";
	import { SHOWCASE_LEVELS, STUDIO_LINES, STUDIO_TABS, isStudioTab } from "@yard/web/lib/studio/studio.ts";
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
	let settingAnchor = $state<HTMLElement | null>(null); // ui-state: the Showcase chip, its popover hangs from it
	let settingOpen = $state(false); // ui-state: the Showcase popover is open

	const level = $derived(SHOWCASE_LEVELS.find((l) => l.value === studio.showcase.level)!);
	const counts = $derived<Record<string, number | undefined>>({ pipeline: studio.worthShowing.length + studio.inTheWorks.length, videos: studio.videos.length, templates: studio.templates.length, library: studio.clips.length + studio.phrases.length });
	const tabs = $derived(STUDIO_TABS.map((t) => ({ value: t.value, label: t.label, count: studio.loaded ? counts[t.value] : undefined, data: { "data-studio-tab": t.value } })));
	const line = $derived(STUDIO_LINES[studio.tab === "library" && studio.filter === "voice" ? "voice" : studio.tab]);
	const room = { tag: "Studio agent", name: "Studio", subtitle: "Works in studio/", reads: { what: "the Studio", after: ": its videos, library, templates and design brief." }, intro: "The Studio agent makes videos from what your projects made, in studio/. What you ask here starts a Studio project, and the agent answers there." };
</script>

<PageWithChat session={studio.session} title="Studio agent" {room} placeholder="Ask the Studio…" ask={(text) => studio.send(text)}>
	<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="studio">
		<header class="flex flex-col gap-2 px-4 pt-3 max-sm:px-3">
			<div class="flex flex-wrap items-center gap-2">
				<h1 class="m-0 text-h3 font-semibold">Studio</h1>
				<span class="inline-flex h-6 items-center gap-1 rounded-full border border-accent/40 bg-accent-subtle px-2.5 text-small text-accent-text">▶ Content studio</span>

				<span class="flex-1"></span>
				<span bind:this={settingAnchor} class="inline-flex">
					<Button variant="secondary" size="sm" class="rounded-full" haspopup="dialog" expanded={settingOpen} onclick={() => (settingOpen = !settingOpen)}><span class="inline-flex items-center gap-1.5" data-studio-showcase-button><span class="size-2.5 rounded-full border-2 border-current" aria-hidden="true"></span>Showcase: {level.label}<span class="text-small" aria-hidden="true">▾</span></span></Button>
				</span>
				<span bind:this={suggestAnchor} class="inline-flex">
					<Button variant="secondary" size="sm" haspopup="dialog" expanded={studio.suggestionsOpen} onclick={() => studio.toggleSuggestions()}><span data-studio-suggest>✦ Suggestions</span></Button>
				</span>
				{#if studio.canEdit}
					<Button variant="primary" size="sm" loading={studio.busy === "new"} onclick={() => void studio.newVideo()}><span data-studio-new>+ New video</span></Button>
				{/if}
			</div>
			<p class="m-0 text-body text-fg-muted" data-studio-line>{line}</p>
		</header>
		<div class="border-b border-line px-4 max-sm:px-3"><Tabs variant="underline" label="Studio" items={tabs} value={studio.tab} onchange={(v) => isStudioTab(v) && studio.setTab(v)} /></div>

		<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
			<div class="flex w-full flex-col gap-4 p-4 pb-10 max-sm:p-3">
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

		<footer class="flex h-8 flex-none items-center gap-6 border-t border-line bg-bg-subtle px-3 text-small text-fg-muted" data-studio-status>
			<span class="truncate">{studio.statusLine}</span>
		</footer>
	</div>
</PageWithChat>

{#if studio.suggestionsOpen}
	<Popover anchor={suggestAnchor} placement="bottom-end" width={340} padding={8} label="Suggestions" onclose={() => studio.toggleSuggestions(false)}>
		<p class="m-0 flex items-center justify-between px-3 pb-1 pt-1 text-small font-semibold text-fg">✦ Suggestions <span class="font-normal text-fg-muted">Esc to close</span></p>
		<ul class="m-0 flex list-none flex-col p-0" data-studio-suggestions>
			{#each studio.suggestions as s (s.id)}
				<li>
					<button type="button" class="w-full rounded-control border-none bg-transparent px-3 py-2 text-left text-body text-fg hover:bg-surface-hover" data-studio-suggestion={s.id} onclick={() => studio.useSuggestion(s)}>{s.label}</button>
				</li>
			{:else}
				<li class="px-3 py-2 text-body text-fg-muted">Nothing to suggest yet. Ask for anything below.</li>
			{/each}
		</ul>
	</Popover>
{/if}

{#if settingOpen}
	<Popover anchor={settingAnchor} placement="bottom-end" width={340} padding={12} label="Showcase" onclose={() => (settingOpen = false)}>
		<div class="flex flex-col gap-3" data-studio-showcase-setting>
			<p class="m-0 text-small text-fg-muted">How much agents flag as worth showing, for the whole organization.</p>
			<Segmented items={SHOWCASE_LEVELS.map((l) => ({ value: l.value, label: l.label }))} value={studio.showcase.level} size="sm" label="Showcase" disabled={!studio.canEdit} onchange={(v) => void studio.setShowcase({ level: v as typeof studio.showcase.level })} />
			<p class="m-0 text-small text-fg-muted">{level.about}</p>
			<Toggle label="Draft a devlog on each new tag" checked={studio.showcase.devlog} disabled={!studio.canEdit} onchange={(devlog) => void studio.setShowcase({ devlog })} />
			<Toggle label="Capture a clip with what's flagged" checked={studio.showcase.clip} disabled={!studio.canEdit} onchange={(clip) => void studio.setShowcase({ clip })} />
			<Toggle label="Weekly digest of what's worth showing" checked={studio.showcase.digest} disabled={!studio.canEdit} onchange={(digest) => void studio.setShowcase({ digest })} />
		</div>
	</Popover>
{/if}
