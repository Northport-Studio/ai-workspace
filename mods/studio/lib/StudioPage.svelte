<script lang="ts">
	/*
	 * Studio: the workspace's content, with the Studio agent docked at the right. The head (Studio, the Showcase
	 * setting, Suggestions, New video), a line on what the tab is, the tabs with their counts (Pipeline, Videos,
	 * Templates, Library, Design brief), and at the bottom where it lives and how much is in it. Pane's page head,
	 * tabs and status line; each tab is its own file.
	 */
	import { Alert, Button, Icon, Popover, Segmented, Spinner, TabBar, Toggle } from "@yard/shared/ui";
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

	let suggestAnchor = $state<HTMLElement | null>(null); // ui-state: the Suggestions button, the popover hangs from it
	let settingAnchor = $state<HTMLElement | null>(null); // ui-state: the Showcase button, its popover hangs from it
	let settingOpen = $state(false); // ui-state: the Showcase popover is open

	const level = $derived(SHOWCASE_LEVELS.find((l) => l.value === studio.showcase.level)!);
	const counts = $derived<Record<string, number | undefined>>({ pipeline: studio.worthShowing.length + studio.inTheWorks.length, videos: studio.videos.length, templates: studio.templates.length, library: studio.clips.length + studio.phrases.length });
	const tabs = $derived(STUDIO_TABS.map((t) => ({ value: t.value, label: t.label, count: studio.loaded ? counts[t.value] : undefined })));
	const line = $derived(STUDIO_LINES[studio.tab === "library" && studio.filter === "voice" ? "voice" : studio.tab]);
	const room = { tag: "Studio agent", name: "Studio", subtitle: "Works in studio/", reads: { what: "the Studio", after: ": its videos, library, templates and design brief." }, intro: "The Studio agent makes videos from what your projects made, in studio/. What you ask here starts a Studio project, and the agent answers there." };
</script>

<PageWithChat session={studio.session} title="Studio agent" {room} placeholder="Ask the Studio…" ask={(text) => studio.send(text)}>
	<div class="studio" data-view="studio">
		<div class="p-main-head studio-head">
			<h1 class="p-main-title studio-title"><Icon name="film" size="md" />Studio</h1>
			<div class="p-main-actions">
				<span bind:this={settingAnchor} class="studio-anchor">
					<Button size="sm" icon="circle-dot" haspopup="dialog" expanded={settingOpen} onclick={() => (settingOpen = !settingOpen)} data-studio-showcase-button>
						<span class="studio-narrow-hide">Showcase: </span>{level.label}<Icon name="chevron-down" class="p-i" />
					</Button>
				</span>
				<span bind:this={suggestAnchor} class="studio-anchor">
					<Button size="sm" icon="bot" haspopup="dialog" expanded={studio.suggestionsOpen} label="Suggestions" onclick={() => studio.toggleSuggestions()} data-studio-suggest><span class="studio-narrow-hide">Suggestions</span></Button>
				</span>
				{#if studio.canEdit}
					<Button variant="primary" size="sm" icon="plus" loading={studio.busy === "new"} onclick={() => void studio.newVideo()} data-studio-new>New video</Button>
				{/if}
			</div>
		</div>
		<p class="p-c2 studio-line" data-studio-line>{line}</p>
		<!-- Where the strip is short of room (a phone) the tabs scroll sideways, as Pane's tabs do in a narrow pane. -->
		<TabBar label="Studio" items={tabs} value={studio.tab} onchange={(v) => isStudioTab(v) && studio.setTab(v)} class="studio-tabs" data-studio-tabs />

		<div class="studio-scroll" data-scroll>
			<div class="p-vstack studio-body">
				{#if studio.error && !studio.loaded}
					<Alert tone="danger" title="Studio did not load">{studio.error}</Alert>
				{:else if !studio.loaded}
					<div class="studio-loading"><Spinner size={14} /></div>
				{:else}
					{#if studio.error}<Alert tone="warning" title={studio.error} />{/if}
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

		<footer class="studio-status p-c3 p-sm" data-studio-status>
			<span class="p-ell">{studio.statusLine}</span>
		</footer>
	</div>
</PageWithChat>

{#if studio.suggestionsOpen}
	<Popover anchor={suggestAnchor} placement="bottom-end" width={340} padding={8} label="Suggestions" onclose={() => studio.toggleSuggestions(false)}>
		<div class="studio-pop-head"><Icon name="bot" class="p-i" />Suggestions<span class="p-c3 p-sm">Esc to close</span></div>
		<ul class="p-list studio-suggestions" data-studio-suggestions>
			{#each studio.suggestions as s (s.id)}
				<li><button type="button" class="p-row" data-studio-suggestion={s.id} onclick={() => studio.useSuggestion(s)}><span class="p-row-main"><span class="p-row-title">{s.label}</span></span></button></li>
			{:else}
				<li class="p-c2 studio-pop-empty">Nothing to suggest yet. Ask for anything below.</li>
			{/each}
		</ul>
	</Popover>
{/if}

{#if settingOpen}
	<Popover anchor={settingAnchor} placement="bottom-end" width={340} padding={12} label="Showcase" onclose={() => (settingOpen = false)}>
		<div class="p-vstack studio-setting" data-studio-showcase-setting>
			<p class="p-c2 p-sm">How much agents flag as worth showing, for the whole organization.</p>
			<Segmented items={SHOWCASE_LEVELS.map((l) => ({ value: l.value, label: l.label }))} value={studio.showcase.level} size="sm" label="Showcase" disabled={!studio.canEdit} onchange={(v) => void studio.setShowcase({ level: v as typeof studio.showcase.level })} />
			<p class="p-c2 p-sm">{level.about}</p>
			<Toggle label="Draft a devlog on each new tag" checked={studio.showcase.devlog} disabled={!studio.canEdit} onchange={(devlog) => void studio.setShowcase({ devlog })} />
			<Toggle label="Capture a clip with what's flagged" checked={studio.showcase.clip} disabled={!studio.canEdit} onchange={(clip) => void studio.setShowcase({ clip })} />
			<Toggle label="Weekly digest of what's worth showing" checked={studio.showcase.digest} disabled={!studio.canEdit} onchange={(digest) => void studio.setShowcase({ digest })} />
		</div>
	</Popover>
{/if}

<style>
	.studio {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		background: var(--bg);
		color: var(--text);
		width: 100%;
		container: studio / inline-size;
	}
	.studio-head {
		border-bottom: 0;
	}
	.studio-title {
		margin: 0;
	}
	.studio-anchor {
		display: inline-flex;
	}
	.studio-line {
		margin: 0;
		padding: 0 var(--s4) var(--s2);
	}
	.studio :global(.studio-tabs) {
		overflow-x: auto;
		overflow-y: hidden;
		scrollbar-width: none;
	}
	.studio :global(.studio-tabs > .p-tab) {
		flex: none;
	}
	.studio-scroll {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
	}
	.studio-body {
		gap: var(--s4);
		padding: var(--s4) var(--s4) var(--s6);
	}
	.studio-loading {
		display: flex;
		justify-content: center;
		padding: var(--s5) 0;
	}
	.studio-status {
		display: flex;
		flex: none;
		align-items: center;
		height: 28px;
		padding: 0 var(--s3);
		border-top: 1px solid var(--line);
		background: var(--panel);
	}
	.studio-pop-head {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s1) var(--s2) var(--s2);
		font-weight: 600;
	}
	.studio-pop-head > .p-c3 {
		margin-left: auto;
		font-weight: 400;
	}
	.studio-suggestions {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.studio-suggestions .p-row {
		width: 100%;
		border: 0;
		background: transparent;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.studio-pop-empty {
		padding: var(--s2);
	}
	.studio-setting {
		gap: var(--s3);
	}
	.studio-setting p {
		margin: 0;
	}
	@container studio (max-width: 639px) {
		.studio-head {
			padding: 0 var(--s2) 0 var(--s3);
		}
		.studio-narrow-hide {
			display: none;
		}
		.studio-line {
			padding: 0 var(--s3) var(--s2);
		}
		.studio-body {
			padding: var(--s3) var(--s3) var(--s6);
		}
	}
</style>
