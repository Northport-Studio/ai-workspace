<script lang="ts">
	/*
	 * Videos: every video as a card (poster, length, state, outputs that need a look). An open video has a breadcrumb,
	 * Save as template and Approve all, and two tabs: Plan (its sections with their lengths) and Outputs (the master at
	 * the left, which you edit, and every format made from it at the right, by family: Follows master, Adjusted, or
	 * Needs a look with why).
	 */
	import { Button, Status, Tabs } from "@yard/shared/ui";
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
	const STATE_TEXT: Record<string, string> = { follows: "text-fg-muted", adjusted: "text-info-text", "needs a look": "font-semibold text-warn-text" };
	const fileOf = (path: string | null) => (path ? studio.session.fileUrl(path) : null);
</script>

{#if video}
	<section class="flex flex-col gap-3" data-studio-video={video.id}>
		<div class="flex items-center gap-2 max-sm:flex-wrap">
			<nav class="flex min-w-0 items-center gap-1 text-body" aria-label="Breadcrumb">
				<button type="button" class="border-none bg-transparent p-0 text-fg-muted hover:text-fg" onclick={() => studio.setTab("pipeline")}>Studio</button>
				<span class="text-fg-muted">›</span>
				<button type="button" class="border-none bg-transparent p-0 text-fg-muted hover:text-fg" onclick={() => studio.openVideo(null)}>Videos</button>
				<span class="text-fg-muted">›</span>
				<h2 class="m-0 min-w-0 truncate text-h3 font-semibold">{video.title}</h2>
			</nav>
			{#if video.needsLook}<span class="inline-flex h-6 flex-none items-center gap-1.5 whitespace-nowrap rounded-full bg-warn-bg px-2.5 text-small text-warn-text"><span class="size-1.5 rounded-full bg-current"></span>{needsLookLabel(video.needsLook)}</span>{:else}<Status variant="chip" tone={VIDEO_STATES[video.state]?.tone ?? "neutral"} label={VIDEO_STATES[video.state]?.label ?? video.state} />{/if}
			<span class="flex-1"></span>
			{#if studio.canEdit}
				<Button variant="secondary" size="sm" loading={studio.busy === `template:${video.id}`} onclick={() => void studio.saveTemplate(video.id)}><span data-studio-save-template>Save as template</span></Button>
				{#if video.needsLook}<Button variant="primary" size="sm" loading={studio.busy === `approve:${video.id}`} onclick={() => void studio.approveAll(video.id)}><span data-studio-approve>Approve all</span></Button>{/if}
			{/if}
		</div>
		<div class="-mx-4 border-b border-line px-2 max-sm:-mx-3">
			<Tabs variant="underline" label={video.title} items={[{ value: "plan", label: "Plan" }, { value: "outputs", label: "Outputs", count: video.outputs.length }]} value={studio.videoTab} onchange={(v) => (studio.videoTab = v as typeof studio.videoTab)} />
		</div>

		{#if studio.videoTab === "plan"}
			<ol class="m-0 flex list-none flex-col gap-2 p-0" data-studio-plan>
				{#each sections as s, i (i)}
					<li class="flex gap-3 rounded-card border border-line bg-bg px-3 py-2.5">
						<span class="w-6 flex-none text-small text-fg-muted">{i + 1}</span>
						<div class="flex min-w-0 flex-1 flex-col gap-0.5">
							<span class="flex items-baseline gap-2 text-body font-semibold">{s.name}{#if s.seconds !== null}<span class="text-small font-normal text-fg-muted">{lengthText(s.seconds)}</span>{/if}</span>
							{#if s.body}{@const em = /^_([\s\S]*)_$/.exec(s.body.trim())}<p class={["m-0 whitespace-pre-wrap text-body text-fg-muted", em && "italic"]}>{em ? em[1] : s.body}</p>{/if}
						</div>
					</li>
				{:else}
					<li class="whitespace-pre-wrap rounded-card border border-line bg-bg p-3 text-body text-fg">{video.plan || "No plan yet. Ask the Studio agent to draft one."}</li>
				{/each}
			</ol>
		{:else}
			<div class="grid grid-cols-[12rem_minmax(0,1fr)] items-start gap-4 max-md:grid-cols-1" data-studio-outputs>
				<aside class="flex flex-col gap-2" data-studio-master>
					<h3 class="m-0 text-small font-semibold text-fg-muted">Master</h3>
					<StudioPoster id={master?.id ?? video.id} src={fileOf(video.file)} file={video.file} length={video.length} class="rounded-card" />
					{#if master}<span class="text-body font-semibold">{master.format}{master.title !== `Master ${master.format}` ? ` · ${master.title}` : ""}</span>{/if}
					<span class="text-body text-fg-muted">{VIDEO_STATES[video.state]?.label ?? video.state}{video.length ? ` · ${video.length}` : ""}</span>
					<p class="m-0 rounded-card border border-dashed border-line-strong p-2.5 text-body text-fg-muted">You edit this one. Everything on the right is made from it and follows each change, unless you adjusted it by hand.</p>
				</aside>
				<div class="flex min-w-0 flex-col gap-3">
					{#if !families.length}
						<p class="m-0 rounded-card border border-dashed border-line-strong px-4 py-6 text-body text-fg-muted">No outputs yet. The Studio agent renders the master and each format from it.</p>
					{/if}
					{#each families as family (family.name)}
						<div class="flex flex-col gap-1.5">
							<h3 class="m-0 text-body font-semibold">{family.name}</h3>
							<ul class="m-0 flex list-none flex-wrap items-start gap-2 p-0">
								{#each family.outputs as output (output.id)}
									{@const look = output.state === "needs a look"}
									{@const aspect = aspectOf(output.format)}
									<li class={["flex flex-col overflow-hidden rounded-card border bg-bg", aspect < 1 ? "w-24" : aspect === 1 ? "w-36" : "w-44", look ? "border-2 border-dashed border-warn" : "border-line"]} data-studio-output={output.id} data-needs-look={look ? "" : undefined}>
										<StudioPoster id={output.id} src={fileOf(output.file)} file={output.file} length={output.length} aspect={Math.max(aspect, 9 / 16)} />
										<div class="flex flex-col px-2 py-1.5">
											<span class="truncate text-body font-semibold">{output.title}</span>
											<span class={["truncate text-small", STATE_TEXT[output.state] ?? "text-fg-muted"]}>{output.format && aspect >= 1 ? `${output.format} · ` : ""}{OUTPUT_STATES[output.state]?.label ?? output.state}</span>
										</div>
										{#if look && output.reason}<p class="m-0 line-clamp-3 border-t border-line px-2 py-1.5 text-small text-fg-muted" title={output.reason} data-studio-output-reason>{output.reason}</p>{/if}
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
	<p class="m-0 rounded-card border border-dashed border-line-strong px-4 py-6 text-body text-fg-muted" data-studio-videos-empty>No videos yet. Make one from Worth showing, or ask the Studio agent.</p>
{:else}
	<ul class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3 p-0" data-studio-videos>
		{#each studio.videos as v (v.id)}
			<li class="overflow-hidden rounded-card border border-line bg-bg">
				<button type="button" class="flex w-full flex-col border-none bg-transparent p-0 text-left hover:bg-surface-hover" data-studio-video-row={v.id} onclick={() => studio.openVideo(v.id)}>
					<StudioPoster id={v.id} src={fileOf(v.file)} file={v.file} length={v.length} />
					<span class="flex flex-col gap-1 px-2.5 py-2">
						<span class="truncate text-body font-semibold text-fg">{v.title}</span>
						<span class="flex flex-wrap items-center gap-1.5 text-small text-fg-muted">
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
