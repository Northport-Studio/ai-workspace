<script lang="ts">
	/*
	 * Templates: a finished video's shape, kept for the next one. Each card has a poster and its length, the video it
	 * was saved from and how often it was used, its sections as a strip sized by their lengths, its style (what is
	 * under the sections), Make one like this and Edit template.
	 */
	import { Button } from "@yard/shared/ui";
	import StudioPoster from "./StudioPoster.svelte";
	import { lengthText, sectionsOf, tintOf, totalOf } from "@yard/web/lib/studio/studio.ts";
	import type { StudioState } from "./studio.svelte.ts";

	interface Props {
		studio: StudioState;
	}

	let { studio }: Props = $props();

	const cards = $derived(
		studio.templates.map((t) => {
			const entity = studio.entities.template.find((e) => e.id === t.id);
			const from = (entity?.components.Tags?.data as { tags?: string[] } | undefined)?.tags?.find((x) => x.startsWith("from:"))?.slice(5);
			const sections = sectionsOf(t.sections);
			const total = totalOf(sections);
			const style = sections.flatMap((s) => s.body.split("\n")).map((l) => l.replace(/^[-*]\s+/, "").trim()).filter((l) => l && l.length <= 40).slice(0, 4);
			return { ...t, sections, total, style, from: studio.videos.find((v) => v.id === from) ?? null, used: studio.videos.filter((v) => v.templateId === t.id).length };
		}),
	);
	const segment = (name: string) => `hsl(${tintOf(name)} 45% 38%)`;
</script>

{#if !cards.length}
	<p class="m-0 rounded-card border border-dashed border-line-strong px-4 py-6 text-body text-fg-muted" data-studio-templates-empty>No templates yet. Open a finished video and choose Save as template to keep its shape.</p>
{:else}
	<ul class="m-0 grid list-none grid-cols-2 gap-3 p-0 max-md:grid-cols-1" data-studio-templates>
		{#each cards as t (t.id)}
			<li class="flex flex-col gap-2.5 rounded-card border border-line bg-bg p-3" data-studio-template={t.id}>
				<div class="flex gap-3">
					<StudioPoster id={t.id} src={t.from?.file ? studio.session.fileUrl(t.from.file) : null} file={t.from?.file} length={t.total ? lengthText(t.total) : null} class="w-32 flex-none rounded-control" />
					<div class="flex min-w-0 flex-col">
						<span class="truncate text-body font-semibold">{t.title}</span>
						<span class="truncate text-body text-fg-muted">{t.from ? `Saved from ${t.from.title}` : `${t.sections.length} sections`}</span>
						<span class="text-body text-fg-muted">{t.used ? `Used ${t.used}×` : "Not used yet"}</span>
					</div>
				</div>
				{#if t.sections.length}
					<div class="flex h-6 overflow-hidden rounded-control" data-studio-strip>
						{#each t.sections as s, i (i)}
							<span class="flex min-w-0 items-center truncate border-r border-bg px-1.5 text-small text-white last:border-r-0" style:flex-grow={s.seconds ?? 5} style:flex-basis="0" style:background={segment(s.name)} title="{s.name}{s.seconds !== null ? ` · ${lengthText(s.seconds)}` : ''}">{s.name}</span>
						{/each}
					</div>
				{/if}
				{#if t.style.length}
					<div class="flex flex-wrap gap-1">{#each t.style as line (line)}<span class="rounded-control bg-surface px-2 text-body leading-6 text-fg-muted">{line}</span>{/each}</div>
				{/if}
				{#if studio.canEdit}
					<div class="flex gap-1">
						<Button variant="secondary" size="sm" loading={studio.busy === t.id} onclick={() => void studio.makeFromTemplate(t.id)}><span data-studio-make>Make one like this</span></Button>
						<Button variant="ghost" size="sm" onclick={() => studio.ask(`Edit the “${t.title}” template: `)}>Edit template</Button>
					</div>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
<p class="m-0 rounded-card border border-dashed border-line-strong px-3 py-2.5 text-body text-fg-muted">+ Any finished video: open it, then Save as template. The sections and style are kept; you name it.</p>
