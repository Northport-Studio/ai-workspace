<script lang="ts">
	/*
	 * Videos: every video as a card (poster, length, state, outputs that need a look). An open video has a breadcrumb,
	 * Save as template and Approve all, and two tabs: Plan (its sections with their lengths) and Outputs (the master at
	 * the left, which you edit, and every format made from it at the right, by family: Follows master, Adjusted, or
	 * Needs a look with why).
	 */
	import { Button, Icon, Status, TabBar } from "@yard/shared/ui";
	import StudioPoster from "./StudioPoster.svelte";
	import { OUTPUT_STATES, VIDEO_STATES, aspectOf, lengthText, needsLookLabel, sectionsOf, type OutputRow } from "@yard/web/lib/studio/studio.ts";
	import type { StudioState } from "./studio.svelte.ts";

	interface Props {
		studio: StudioState;
	}

	let { studio }: Props = $props();

	const video = $derived(studio.video);
	const master = $derived(video?.outputs.find((o) => o.master) ?? null);
	const families = $derived.by(() => {
		const map = new Map<string, OutputRow[]>();
		for (const o of video?.outputs ?? []) if (!o.master) map.set(o.family, [...(map.get(o.family) ?? []), o]);
		const rank = (name: string) => {
			const i = FAMILIES.findIndex((f) => name.startsWith(f));
			return i < 0 ? FAMILIES.length : i;
		};
		return [...map].map(([name, outputs]) => ({ name, outputs })).sort((a, b) => rank(a.name) - rank(b.name));
	});
	const sections = $derived(video ? sectionsOf(video.plan) : []);
	/** Families in the order the Outputs view lists them: the cuts first, the stills last. */
	const FAMILIES = ["Reels", "Store", "Wide", "Thumbnails"];
	const fileOf = (path: string | null) => (path ? studio.session.fileUrl(path) : null);
	const widthOf = (aspect: number) => (aspect < 1 ? "tall" : aspect === 1 ? "square" : "wide");
</script>

{#if video}
	<section class="p-vstack open" data-studio-video={video.id}>
		<div class="open-head">
			<nav class="crumbs" aria-label="Breadcrumb">
				<button type="button" class="crumb" onclick={() => studio.setTab("pipeline")}>Studio</button>
				<Icon name="chevron-right" size="xs" class="p-c3" />
				<button type="button" class="crumb" onclick={() => studio.openVideo(null)}>Videos</button>
				<Icon name="chevron-right" size="xs" class="p-c3" />
				<h2 class="p-ell open-title">{video.title}</h2>
			</nav>
			{#if video.needsLook}<span class="p-badge warning"><Icon name="flag" size="xs" />{needsLookLabel(video.needsLook)}</span>{:else}<Status variant="chip" tone={VIDEO_STATES[video.state]?.tone ?? "neutral"} label={VIDEO_STATES[video.state]?.label ?? video.state} />{/if}
			<span class="p-grow"></span>
			{#if studio.canEdit}
				<Button variant="secondary" size="sm" icon="layout-template" loading={studio.busy === `template:${video.id}`} onclick={() => void studio.saveTemplate(video.id)}><span data-studio-save-template>Save as template</span></Button>
				{#if video.needsLook}<Button variant="primary" size="sm" icon="check" loading={studio.busy === `approve:${video.id}`} onclick={() => void studio.approveAll(video.id)}><span data-studio-approve>Approve all</span></Button>{/if}
			{/if}
		</div>
		<TabBar label={video.title} items={[{ value: "plan", label: "Plan" }, { value: "outputs", label: "Outputs", count: video.outputs.length }]} value={studio.videoTab} onchange={(v) => (studio.videoTab = v as typeof studio.videoTab)} />

		{#if studio.videoTab === "plan"}
			<ol class="plan" data-studio-plan>
				{#each sections as s, i (i)}
					<li class="p-card plan-step">
						<span class="p-c3 p-sm plan-n">{i + 1}</span>
						<div class="plan-text">
							<span class="plan-name">{s.name}{#if s.seconds !== null}<span class="p-c3 p-sm">{lengthText(s.seconds)}</span>{/if}</span>
							{#if s.body}{@const em = /^_([\s\S]*)_$/.exec(s.body.trim())}<p class={["p-c2 plan-body", em && "em"]}>{em ? em[1] : s.body}</p>{/if}
						</div>
					</li>
				{:else}
					<li class="p-card plan-step plan-body">{video.plan || "No plan yet. Ask the Studio agent to draft one."}</li>
				{/each}
			</ol>
		{:else}
			<div class="outputs" data-studio-outputs>
				<aside class="p-vstack master" data-studio-master>
					<h3 class="p-c2 p-sm section-head">Master</h3>
					<StudioPoster id={master?.id ?? video.id} src={fileOf(video.file)} file={video.file} length={video.length} class="master-poster" />
					{#if master}<span class="strong">{master.format}{master.title !== `Master ${master.format}` ? ` · ${master.title}` : ""}</span>{/if}
					<span class="p-c2">{VIDEO_STATES[video.state]?.label ?? video.state}{video.length ? ` · ${video.length}` : ""}</span>
					<p class="p-c2 hint">You edit this one. Everything on the right is made from it and follows each change, unless you adjusted it by hand.</p>
				</aside>
				<div class="p-vstack families">
					{#if !families.length}
						<p class="p-c2 empty">No outputs yet. The Studio agent renders the master and each format from it.</p>
					{/if}
					{#each families as family (family.name)}
						<div class="p-vstack family">
							<h3 class="section-head">{family.name}</h3>
							<ul class="family-list">
								{#each family.outputs as output (output.id)}
									{@const look = output.state === "needs a look"}
									{@const aspect = aspectOf(output.format)}
									<li class={["p-card output", widthOf(aspect), look && "look"]} data-studio-output={output.id} data-needs-look={look ? "" : undefined}>
										<StudioPoster id={output.id} src={fileOf(output.file)} file={output.file} length={output.length} aspect={Math.max(aspect, 9 / 16)} />
										<div class="output-text">
											<span class="p-ell strong">{output.title}</span>
											<span class={["p-sm p-ell", "state", output.state === "adjusted" ? "adjusted" : look ? "needs" : "p-c2"]}>{output.format && aspect >= 1 ? `${output.format} · ` : ""}{OUTPUT_STATES[output.state]?.label ?? output.state}</span>
										</div>
										{#if look && output.reason}<p class="p-c2 p-sm reason" title={output.reason} data-studio-output-reason>{output.reason}</p>{/if}
									</li>
								{/each}
							</ul>
						</div>
					{/each}
				</div>
			</div>
		{/if}
	</section>
{:else if !studio.videos.length}
	<p class="p-c2 empty" data-studio-videos-empty>No videos yet. Make one from Worth showing, or ask the Studio agent.</p>
{:else}
	<ul class="tiles" data-studio-videos>
		{#each studio.videos as v (v.id)}
			<li class="p-card tile">
				<button type="button" class="tile-open" data-studio-video-row={v.id} onclick={() => studio.openVideo(v.id)}>
					<StudioPoster id={v.id} src={fileOf(v.file)} file={v.file} length={v.length} />
					<span class="tile-text">
						<span class="p-ell strong">{v.title}</span>
						<span class="p-c2 p-sm tile-meta">
							<Status variant="chip" tone={VIDEO_STATES[v.state]?.tone ?? "neutral"} label={VIDEO_STATES[v.state]?.label ?? v.state} />
							{v.outputs.length} {v.outputs.length === 1 ? "output" : "outputs"}
							{#if v.needsLook}<Status variant="chip" tone="warn" label={needsLookLabel(v.needsLook)} />{/if}
						</span>
					</span>
				</button>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.open {
		gap: var(--s3);
	}
	.open-head {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
	}
	.crumbs {
		display: flex;
		align-items: center;
		gap: var(--s1);
		min-width: 0;
	}
	.crumb {
		padding: 0;
		border: 0;
		background: transparent;
		font: inherit;
		color: var(--text-2);
		cursor: pointer;
	}
	.crumb:hover {
		color: var(--text);
	}
	.open-title {
		margin: 0;
		min-width: 0;
		font-size: var(--text-lg);
		font-weight: 600;
	}
	.strong {
		font-weight: 600;
		color: var(--text);
	}
	.plan {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.plan-step {
		display: flex;
		gap: var(--s3);
		padding: var(--s2) var(--s3);
	}
	.plan-n {
		flex: none;
		width: 20px;
	}
	.plan-text {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.plan-name {
		display: flex;
		align-items: baseline;
		gap: var(--s2);
		font-weight: 600;
	}
	.plan-name > .p-c3 {
		font-weight: 400;
	}
	.plan-body {
		margin: 0;
		white-space: pre-wrap;
	}
	.plan-body.em {
		font-style: italic;
	}
	.outputs {
		display: grid;
		grid-template-columns: 192px minmax(0, 1fr);
		align-items: start;
		gap: var(--s4);
	}
	.master {
		gap: var(--s2);
	}
	.master :global(.master-poster) {
		border-radius: var(--r-3);
	}
	.section-head {
		margin: 0;
		font-size: var(--text-md);
		font-weight: 600;
	}
	.master .section-head {
		font-size: var(--text-sm);
	}
	.hint,
	.empty {
		margin: 0;
		padding: var(--s3);
		border: 1px dashed var(--line-strong);
		border-radius: var(--r-3);
	}
	.empty {
		padding: var(--s5) var(--s4);
	}
	.families {
		gap: var(--s3);
		min-width: 0;
	}
	.family {
		gap: var(--s2);
	}
	.family-list {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: var(--s2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.output {
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}
	.output.tall {
		width: 96px;
	}
	.output.square {
		width: 144px;
	}
	.output.wide {
		width: 176px;
	}
	.output.look {
		box-shadow: 0 0 0 2px var(--warning);
	}
	.output-text {
		display: flex;
		flex-direction: column;
		padding: var(--s1) var(--s2);
	}
	.state.adjusted {
		color: var(--info-text);
	}
	.state.needs {
		color: var(--warning-text);
		font-weight: 600;
	}
	.reason {
		display: -webkit-box;
		margin: 0;
		padding: var(--s1) var(--s2);
		overflow: hidden;
		border-top: 1px solid var(--line);
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(224px, 1fr));
		gap: var(--s3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.tile {
		overflow: hidden;
	}
	.tile-open {
		display: flex;
		flex-direction: column;
		width: 100%;
		padding: 0;
		border: 0;
		background: transparent;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.tile-open:hover {
		background: var(--hover);
	}
	.tile-text {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s2) var(--s3);
	}
	.tile-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s1);
	}
	@container studio (max-width: 767px) {
		.outputs {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@container studio (max-width: 639px) {
		.open-head {
			flex-wrap: wrap;
		}
	}
</style>
