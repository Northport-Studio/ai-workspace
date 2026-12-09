<script lang="ts">
	/*
	 * Videos: every video with its state and how many outputs need a look; an open video shows its plan and its
	 * outputs (format, Follows master, Adjusted or Needs a look with the reason), and Save as template.
	 */
	import { Button, Icon, Status } from "@yard/shared/ui";
	import { OUTPUT_STATES, VIDEO_STATES, needsLookLabel } from "./studio.ts";
	import type { StudioState } from "./studio.svelte.ts";

	interface Props {
		studio: StudioState;
	}

	let { studio }: Props = $props();

	const video = $derived(studio.video);
</script>

{#if video}
	<section class="flex flex-col gap-4" data-studio-video={video.id}>
		<div class="flex flex-wrap items-center gap-3">
			<Button variant="ghost" size="sm" onclick={() => studio.openVideo(null)}><span class="inline-flex items-center gap-1"><Icon name="chevron-left" size={14} />Videos</span></Button>
			<h2 class="m-0 min-w-0 flex-1 truncate text-h2 font-normal">{video.title}</h2>
			<Status variant="chip" tone={VIDEO_STATES[video.state]?.tone ?? "neutral"} label={VIDEO_STATES[video.state]?.label ?? video.state} />
			{#if studio.canEdit}
				<Button variant="secondary" size="sm" loading={studio.busy === `template:${video.id}`} onclick={() => void studio.saveTemplate(video.id)}><span data-studio-save-template>Save as template</span></Button>
			{/if}
		</div>
		{#if video.plan}<pre class="m-0 whitespace-pre-wrap rounded-card border border-line bg-canvas p-4 font-sans text-body text-fg" data-studio-plan>{video.plan}</pre>{/if}
		<h3 class="m-0 flex items-center gap-2 text-h3 font-normal">Outputs {#if video.needsLook}<Status variant="chip" tone="warn" label={needsLookLabel(video.needsLook)} />{/if}</h3>
		{#if !video.outputs.length}
			<p class="m-0 text-body text-fg-muted">No outputs yet. The Studio agent renders the master and each format from it.</p>
		{:else}
			<ul class="m-0 list-none overflow-hidden rounded-card border border-line p-0" data-studio-outputs>
				{#each video.outputs as output (output.id)}
					{@const look = output.state === "needs a look"}
					<li class="flex flex-col gap-1 border-b border-line px-4 py-3 last:border-b-0" data-studio-output={output.id} data-needs-look={look ? "" : undefined}>
						<div class="flex items-center gap-3">
							<span class="min-w-0 flex-1 truncate text-body font-medium">{output.title}</span>
							{#if output.format}<span class="text-small text-fg-muted">{output.format}</span>{/if}
							<Status variant="chip" tone={look ? "warn" : (OUTPUT_STATES[output.state]?.tone ?? "neutral")} label={look ? "Needs a look" : (OUTPUT_STATES[output.state]?.label ?? output.state)} />
						</div>
						{#if look && output.reason}<p class="m-0 text-small text-fg-muted" data-studio-output-reason>{output.reason}</p>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{:else if !studio.videos.length}
	<p class="m-0 rounded-card border border-line px-4 py-6 text-body text-fg-muted" data-studio-videos-empty>No videos yet. Start one from Worth showing, or ask the Studio agent.</p>
{:else}
	<ul class="m-0 list-none overflow-hidden rounded-card border border-line p-0" data-studio-videos>
		{#each studio.videos as v (v.id)}
			<li class="border-b border-line last:border-b-0">
				<button type="button" class="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 border-none bg-transparent px-4 py-3 text-left hover:bg-surface-hover" data-studio-video-row={v.id} onclick={() => studio.openVideo(v.id)}>
					<span class="min-w-[12rem] flex-1 truncate text-body font-medium text-fg">{v.title}</span>
					<span class="text-small text-fg-muted">{v.outputs.length} {v.outputs.length === 1 ? "output" : "outputs"}</span>
					{#if v.needsLook}<Status variant="chip" tone="warn" label={needsLookLabel(v.needsLook)} />{/if}
					<Status variant="chip" tone={VIDEO_STATES[v.state]?.tone ?? "neutral"} label={VIDEO_STATES[v.state]?.label ?? v.state} />
				</button>
			</li>
		{/each}
	</ul>
{/if}
