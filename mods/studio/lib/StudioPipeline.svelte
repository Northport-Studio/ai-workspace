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

	const LANE = "flex min-w-0 flex-col gap-2 rounded-card bg-surface p-2.5";
	const CARD = "overflow-hidden rounded-card border border-line bg-bg";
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
</script>

<div class="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-start gap-3 max-md:grid-cols-1">
	<section class={LANE} data-studio-worth>
		<h2 class="m-0 flex items-baseline gap-1.5 whitespace-nowrap px-1 text-body font-semibold">
			<span aria-hidden="true">◎</span>Worth showing <span class="font-normal text-fg-muted" data-studio-worth-count>{studio.worthShowing.length} new</span>
			<span class="ml-auto min-w-0 truncate text-small font-normal text-fg-muted max-sm:hidden">picked from your projects</span>
		</h2>
		{#if !studio.worthShowing.length}
			<p class="m-0 rounded-card border border-dashed border-line-strong px-4 py-6 text-body text-fg-muted" data-studio-worth-empty>
				{studio.showcase.level === "off" ? "Showcase is off, so agents don't flag anything." : "Nothing yet. When an agent finishes something worth showing, it lands here with a pitch and a clip."}
			</p>
		{:else}
			<ul class="m-0 flex list-none flex-col gap-2 p-0">
				{#each studio.worthShowing as item (item.id)}
					{@const project = studio.project(item.projectId)}
					<li class={CARD} data-studio-showcase={item.id}>
						<StudioPoster id={item.id} src={item.clip ? studio.session.fileUrl(item.clip) : null} file={item.clip} length={item.length} badge={kindLabel(item.kind)} aspect={5.6} />
						<div class="flex flex-col gap-1 px-2.5 pb-2 pt-2">
							<span class="truncate text-body font-semibold">{item.title}</span>
							<p class="m-0 truncate text-body text-fg-muted">
								{#if project}✓ <a class="text-fg-muted hover:text-fg" href="{base}/c/{project.slug}">{project.title}</a>{:else if item.projectId}From a closed project{:else}From the workspace{/if}{item.build ? ` · build ${item.build}` : ""}
							</p>
							<p class="m-0 text-body text-fg">{item.pitch}</p>
							{#if item.clip}<p class="m-0 truncate font-mono text-small text-fg-muted" data-studio-showcase-clip>{item.clip}</p>{/if}
							{#if studio.canEdit}
								<div class="mt-1 flex items-center gap-1">
									<Button size="sm" loading={studio.busy === item.id} onclick={() => void studio.startVideo(item.id)}><span data-studio-start>Make a video</span></Button>
									<Button variant="ghost" size="sm" onclick={() => studio.ask(`Add “${item.title}” to the next devlog: ${item.pitch}`)}>Add to devlog</Button>
									<span class="flex-1"></span>
									<IconButton label="Dismiss" variant="bare" size={28} disabled={studio.busy === item.id} onclick={() => void studio.dismiss(item.id)} data-studio-dismiss=""><Icon name="close" size={14} /></IconButton>
								</div>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class={LANE} data-studio-works>
		<h2 class="m-0 flex items-baseline gap-1.5 whitespace-nowrap px-1 text-body font-semibold">
			In the works <span class="font-normal text-fg-muted">{studio.inTheWorks.length}</span>
			<span class="ml-auto min-w-0 truncate text-small font-normal text-fg-muted max-sm:hidden">any project can add one</span>
		</h2>
		{#if !studio.videos.length}
			<p class="m-0 rounded-card border border-dashed border-line-strong px-4 py-6 text-body text-fg-muted">No videos yet. Make one from Worth showing, or from a template.</p>
		{/if}
		{#each groups as group (group.name)}
			<h3 class="m-0 mt-1 px-1 text-body font-semibold text-fg-muted">{group.name} <span class="font-normal">{group.videos.length}</span></h3>
			<ul class="m-0 flex list-none flex-col gap-2 p-0">
				{#each group.videos as v (v.id)}
					<li class={CARD}>
						<div class="flex items-center gap-2.5 p-2">
							<button type="button" class="flex min-w-0 flex-1 items-center gap-2.5 border-none bg-transparent p-0 text-left" data-studio-work={v.id} onclick={() => { studio.setTab("videos"); studio.openVideo(v.id); }}>
								<StudioPoster id={v.id} src={v.file ? studio.session.fileUrl(v.file) : null} file={v.file} class="w-16 flex-none rounded-control" />
								<span class="flex min-w-0 flex-col">
									<span class="truncate text-body font-semibold text-fg">{v.title}</span>
									<span class="truncate text-body text-fg-muted">{subline(v)}</span>
								</span>
							</button>
							{#if v.state === "needs review"}
								<Button size="sm" onclick={() => { studio.setTab("videos"); studio.openVideo(v.id); }}>Review</Button>
							{:else if savedAsTemplate(v)}
								<span class="inline-flex h-6 flex-none items-center gap-1 rounded-control bg-surface px-2 text-small text-fg-muted">◇ template</span>
							{:else if v.state !== "done" && Date.now() - Date.parse(v.updatedAt) < 2 * 86_400_000}
								<span class="inline-flex h-6 flex-none items-center rounded-control bg-accent-subtle px-2 text-small text-accent-text">new</span>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/each}
	</section>
</div>
