<script lang="ts">
	/*
	 * Pipeline: Worth showing (what agents flagged, with the pitch, the clip and where it came from: Start a video,
	 * Dismiss), In the works (videos not published yet), and the Showcase setting (how much agents flag, and the
	 * switches for devlog drafts, clips and the weekly digest).
	 */
	import { Button, Popover, Segmented, Status, Tag, Toggle } from "@yard/shared/ui";
	import { SHOWCASE_LEVELS, VIDEO_STATES, needsLookLabel } from "./studio.ts";
	import type { StudioState } from "./studio.svelte.ts";

	interface Props {
		studio: StudioState;
		base: string;
	}

	let { studio, base }: Props = $props();

	let settingAnchor = $state<HTMLElement | null>(null); // ui-state: the Showcase button, the popover hangs from it
	let settingOpen = $state(false); // ui-state: the Showcase popover is open

	const level = $derived(SHOWCASE_LEVELS.find((l) => l.value === studio.showcase.level)!);
	const CARD = "rounded-card border border-line bg-bg";
</script>

<section class="flex flex-col gap-3" data-studio-worth>
	<div class="flex items-center gap-3">
		<h2 class="m-0 flex-1 text-h3 font-normal">Worth showing <span class="ml-1 rounded-full bg-accent-subtle px-2 text-small font-semibold text-accent-text" data-studio-worth-count>{studio.worthShowing.length}</span></h2>
		<span bind:this={settingAnchor} class="inline-flex">
			<Button variant="ghost" size="sm" onclick={() => (settingOpen = !settingOpen)}><span data-studio-showcase-button>Showcase: {level.label}</span></Button>
		</span>
	</div>
	{#if !studio.worthShowing.length}
		<p class="m-0 rounded-card border border-line px-4 py-6 text-body text-fg-muted" data-studio-worth-empty>
			{studio.showcase.level === "off" ? "Showcase is off, so agents don't flag anything." : "Nothing yet. When an agent finishes something worth showing, it lands here with a pitch and a clip."}
		</p>
	{:else}
		<ul class="m-0 grid list-none grid-cols-2 gap-3 p-0 max-md:grid-cols-1">
			{#each studio.worthShowing as item (item.id)}
				{@const project = studio.project(item.projectId)}
				<li class={[CARD, "flex flex-col gap-2 p-4"]} data-studio-showcase={item.id}>
					<div class="flex items-center gap-2">
						<span class="min-w-0 flex-1 truncate text-body font-semibold">{item.title}</span>
						<Tag>{item.kind}</Tag>
					</div>
					<p class="m-0 text-body text-fg">{item.pitch}</p>
					{#if item.clip}<p class="m-0 truncate font-mono text-small text-fg-muted" data-studio-showcase-clip>{item.clip}</p>{/if}
					<p class="m-0 text-small text-fg-muted">
						{[project ? null : item.projectId ? "From a closed project" : null, item.build ? `Build ${item.build}` : null].filter(Boolean).join(" · ")}{#if project}{item.build ? " · " : ""}From <a class="text-accent-text" href="{base}/c/{project.slug}">{project.title}</a>{/if}
					</p>
					{#if studio.canEdit}
						<div class="flex gap-2">
							<Button size="sm" loading={studio.busy === item.id} onclick={() => void studio.startVideo(item.id)}><span data-studio-start>Start a video</span></Button>
							<Button variant="ghost" size="sm" disabled={studio.busy === item.id} onclick={() => void studio.dismiss(item.id)}><span data-studio-dismiss>Dismiss</span></Button>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<section class="flex flex-col gap-3" data-studio-works>
	<h2 class="m-0 text-h3 font-normal">In the works</h2>
	{#if !studio.inTheWorks.length}
		<p class="m-0 rounded-card border border-line px-4 py-6 text-body text-fg-muted">No videos in the works. Start one from Worth showing, or from a template.</p>
	{:else}
		<ul class="m-0 list-none overflow-hidden rounded-card border border-line p-0">
			{#each studio.inTheWorks as video (video.id)}
				<li class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line px-4 py-3 last:border-b-0">
					<button type="button" class="min-w-[12rem] flex-1 truncate border-none bg-transparent p-0 text-left text-body font-medium text-fg" onclick={() => { studio.setTab("videos"); studio.openVideo(video.id); }}>{video.title}</button>
					{#if video.needsLook}<Status variant="chip" tone="warn" label={needsLookLabel(video.needsLook)} />{/if}
					<Status variant="chip" tone={VIDEO_STATES[video.state]?.tone ?? "neutral"} label={VIDEO_STATES[video.state]?.label ?? video.state} />
				</li>
			{/each}
		</ul>
	{/if}
</section>

{#if settingOpen}
	<Popover anchor={settingAnchor} placement="bottom-end" width={340} padding={12} label="Showcase" onclose={() => (settingOpen = false)}>
		<div class="flex flex-col gap-3" data-studio-showcase-setting>
			<p class="m-0 text-small text-fg-muted">How much agents flag as worth showing, for the whole organization.</p>
			<Segmented items={SHOWCASE_LEVELS.map((l) => ({ value: l.value, label: l.label }))} value={studio.showcase.level} size="sm" label="Showcase" disabled={!studio.canEdit} onchange={(v) => void studio.setShowcase({ level: v as typeof studio.showcase.level })} />
			<p class="m-0 text-small text-fg-muted">{level.about}</p>
			<Toggle label="Draft a devlog when a project is done" checked={studio.showcase.devlog} disabled={!studio.canEdit} onchange={(devlog) => void studio.setShowcase({ devlog })} />
			<Toggle label="Capture a clip with what's flagged" checked={studio.showcase.clip} disabled={!studio.canEdit} onchange={(clip) => void studio.setShowcase({ clip })} />
			<Toggle label="Weekly digest of what's worth showing" checked={studio.showcase.digest} disabled={!studio.canEdit} onchange={(digest) => void studio.setShowcase({ digest })} />
		</div>
	</Popover>
{/if}
