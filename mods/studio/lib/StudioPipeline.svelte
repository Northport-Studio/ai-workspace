<script lang="ts">
	/*
	 * Pipeline, two lanes. Worth showing: what agents flagged, each with its clip's poster, its kind and length, where
	 * it came from and the pitch (Make a video, Add to devlog, ×). In the works: every video by where it is (Needs
	 * review, Drafting, Done), each with its poster and what is next.
	 */
	import { Button, Icon, IconButton } from "@yard/shared/ui";
	import StudioPoster from "./StudioPoster.svelte";
	import { needsLookLabel, type VideoRow } from "@yard/web/lib/studio/studio.ts";
	import type { StudioState } from "./studio.svelte.ts";

	interface Props {
		studio: StudioState;
		base: string;
	}

	let { studio, base }: Props = $props();

	const kindLabel = (kind: string) => kind[0]!.toUpperCase() + kind.slice(1);
	const fromTemplate = (v: VideoRow) => studio.templates.find((t) => t.id === v.templateId)?.title;
	const savedAsTemplate = (v: VideoRow) => studio.entities.template.some((t) => (t.components.Tags?.data as { tags?: string[] } | undefined)?.tags?.includes(`from:${v.id}`));
	const groups = $derived([
		{ name: "Needs review", videos: studio.videos.filter((v) => v.state === "needs review") },
		{ name: "Drafting", videos: studio.videos.filter((v) => v.state === "drafting" || v.state === "idea") },
		{ name: "Done", videos: studio.videos.filter((v) => v.state === "done") },
	].filter((g) => g.videos.length));
	const subline = (v: VideoRow) =>
		[
			v.state === "needs review" ? (v.needsLook ? needsLookLabel(v.needsLook) : "Review") : v.state === "done" ? "Published" : v.state === "idea" ? "Idea" : "Plan",
			v.outputs.length ? `${v.outputs.filter((o) => o.master).length || 1} master, ${v.outputs.filter((o) => !o.master).length} outputs` : null,
			fromTemplate(v) ? `made like ${fromTemplate(v)}` : null,
		]
			.filter(Boolean)
			.join(" · ");
	const open = (id: string) => {
		studio.setTab("videos");
		studio.openVideo(id);
	};
</script>

<div class="lanes">
	<section class="lane" data-studio-worth>
		<h2 class="lane-head">
			<Icon name="target" size="sm" />Worth showing <span class="p-c3" data-studio-worth-count>{studio.worthShowing.length} new</span>
			<span class="p-c3 p-sm lane-hint">picked from your projects</span>
		</h2>
		{#if !studio.worthShowing.length}
			<p class="p-c2 lane-empty" data-studio-worth-empty>
				{studio.showcase.level === "off" ? "Showcase is off, so agents don't flag anything." : "Nothing yet. When an agent finishes something worth showing, it lands here with a pitch and a clip."}
			</p>
		{:else}
			<ul class="cards">
				{#each studio.worthShowing as item (item.id)}
					{@const project = studio.project(item.projectId)}
					<li class="p-card card" data-studio-showcase={item.id}>
						<StudioPoster id={item.id} src={item.clip ? studio.session.fileUrl(item.clip) : null} file={item.clip} length={item.length} badge={kindLabel(item.kind)} aspect={5.6} />
						<div class="p-vstack card-body">
							<span class="p-ell card-title">{item.title}</span>
							<p class="p-c2 from">
								{#if project}<Icon name="check" size="xs" /><a class="card-link p-ell" href="{base}/c/{project.slug}">{project.title}</a>{:else if item.projectId}From a closed project{:else}From the workspace{/if}{item.build ? ` · build ${item.build}` : ""}
							</p>
							<p>{item.pitch}</p>
							{#if item.clip}<p class="p-mono p-c3 p-sm p-ell" data-studio-showcase-clip>{item.clip}</p>{/if}
							{#if studio.canEdit}
								<div class="p-hstack card-actions">
									<Button size="sm" icon="clapperboard" loading={studio.busy === item.id} onclick={() => void studio.startVideo(item.id)}><span data-studio-start>Make a video</span></Button>
									<Button variant="ghost" size="sm" onclick={() => studio.ask(`Add “${item.title}” to the next devlog: ${item.pitch}`)}>Add to devlog</Button>
									<span class="p-grow"></span>
									<IconButton label="Dismiss" variant="bare" size={28} disabled={studio.busy === item.id} onclick={() => void studio.dismiss(item.id)} data-studio-dismiss=""><Icon name="x" size="sm" /></IconButton>
								</div>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="lane" data-studio-works>
		<h2 class="lane-head">
			<Icon name="clapperboard" size="sm" />In the works <span class="p-c3">{studio.inTheWorks.length}</span>
			<span class="p-c3 p-sm lane-hint">any project can add one</span>
		</h2>
		{#if !studio.videos.length}
			<p class="p-c2 lane-empty">No videos yet. Make one from Worth showing, or from a template.</p>
		{/if}
		{#each groups as group (group.name)}
			<h3 class="p-c2 group-head">{group.name} <span class="p-c3">{group.videos.length}</span></h3>
			<ul class="cards">
				{#each group.videos as v (v.id)}
					<li class="p-card work">
						<button type="button" class="work-open" data-studio-work={v.id} onclick={() => open(v.id)}>
							<StudioPoster id={v.id} src={v.file ? studio.session.fileUrl(v.file) : null} file={v.file} class="work-poster" />
							<span class="work-text">
								<span class="p-ell card-title">{v.title}</span>
								<span class="p-c2 p-sm p-ell">{subline(v)}</span>
							</span>
						</button>
						{#if v.state === "needs review"}
							<Button size="sm" onclick={() => open(v.id)}>Review</Button>
						{:else if savedAsTemplate(v)}
							<span class="p-badge"><Icon name="layout-template" size="xs" class="p-i" />template</span>
						{:else if v.state !== "done" && Date.now() - Date.parse(v.updatedAt) < 2 * 86_400_000}
							<span class="p-badge accent">new</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/each}
	</section>
</div>

<style>
	.lanes {
		display: grid;
		grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
		align-items: start;
		gap: var(--s3);
	}
	.lane {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		min-width: 0;
		padding: var(--s2);
		border-radius: var(--r-3);
		background: var(--sunken);
	}
	.lane-head {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin: 0;
		padding: var(--s1) var(--s1) 0;
		font-size: var(--text-md);
		font-weight: 600;
		white-space: nowrap;
	}
	.lane-head > .p-c3 {
		font-weight: 400;
	}
	.lane-hint {
		min-width: 0;
		margin-left: auto;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.lane-empty {
		margin: 0;
		padding: var(--s5) var(--s4);
		border: 1px dashed var(--line-strong);
		border-radius: var(--r-3);
	}
	.group-head {
		margin: var(--s1) 0 0;
		padding: 0 var(--s1);
		font-size: var(--text-md);
		font-weight: 600;
	}
	.group-head > .p-c3 {
		font-weight: 400;
	}
	.cards {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		overflow: hidden;
	}
	.card-body {
		gap: var(--s1);
		padding: var(--s2) var(--s3) var(--s2);
	}
	.card-body p {
		margin: 0;
	}
	.card-title {
		font-weight: 600;
		color: var(--text);
	}
	.from {
		display: flex;
		align-items: center;
		gap: var(--s1);
		min-width: 0;
		white-space: nowrap;
	}
	.card-link {
		color: inherit;
	}
	.card-link:hover {
		color: var(--text);
	}
	.card-actions {
		margin-top: var(--s1);
		gap: var(--s1);
	}
	.work {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s2);
	}
	.work-open {
		display: flex;
		flex: 1;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
		padding: 0;
		border: 0;
		background: transparent;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.work-open :global(.work-poster) {
		flex: none;
		width: 64px;
		border-radius: var(--r-2);
	}
	.work-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	@container studio (max-width: 767px) {
		.lanes {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@container studio (max-width: 639px) {
		.lane-hint {
			display: none;
		}
	}
</style>
