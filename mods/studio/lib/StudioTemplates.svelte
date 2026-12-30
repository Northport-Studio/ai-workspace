<script lang="ts">
	/*
	 * Templates: a finished video's shape, kept for the next one. Each card has a poster and its length, the video it
	 * was saved from and how often it was used, its sections as a strip sized by their lengths, its style (what is
	 * under the sections), Make one like this and Edit template.
	 */
	import { Button, Icon } from "@yard/shared/ui";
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
	// tokens-allow: each section keeps a steady tint of its own, like the posters; text on it is --media-text
	const segment = (name: string) => `hsl(${tintOf(name)} 45% 38%)`;
</script>

{#if !cards.length}
	<p class="p-c2 empty" data-studio-templates-empty>No templates yet. Open a finished video and choose Save as template to keep its shape.</p>
{:else}
	<ul class="cards" data-studio-templates>
		{#each cards as t (t.id)}
			<li class="p-card p-vstack card" data-studio-template={t.id}>
				<div class="card-top">
					<StudioPoster id={t.id} src={t.from?.file ? studio.session.fileUrl(t.from.file) : null} file={t.from?.file} length={t.total ? lengthText(t.total) : null} class="card-poster" />
					<div class="card-text">
						<span class="p-ell title">{t.title}</span>
						<span class="p-c2 p-ell">{t.from ? `Saved from ${t.from.title}` : `${t.sections.length} sections`}</span>
						<span class="p-c3 p-sm">{t.used ? `Used ${t.used}×` : "Not used yet"}</span>
					</div>
				</div>
				{#if t.sections.length}
					<div class="strip" data-studio-strip>
						{#each t.sections as s, i (i)}
							<span class="segment" style:flex-grow={s.seconds ?? 5} style:background={segment(s.name)} title="{s.name}{s.seconds !== null ? ` · ${lengthText(s.seconds)}` : ''}">{s.name}</span>
						{/each}
					</div>
				{/if}
				{#if t.style.length}
					<div class="p-chips">{#each t.style as line (line)}<span class="p-chip">{line}</span>{/each}</div>
				{/if}
				{#if studio.canEdit}
					<div class="p-hstack actions">
						<Button variant="secondary" size="sm" icon="clapperboard" loading={studio.busy === t.id} onclick={() => void studio.makeFromTemplate(t.id)}><span data-studio-make>Make one like this</span></Button>
						<Button variant="ghost" size="sm" icon="pencil" onclick={() => studio.ask(`Edit the “${t.title}” template: `)}>Edit template</Button>
					</div>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
<p class="p-c2 hint"><Icon name="plus" size="sm" />Any finished video: open it, then Save as template. The sections and style are kept; you name it.</p>

<style>
	.cards {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		gap: var(--s3);
		padding: var(--s3);
	}
	.card-top {
		display: flex;
		gap: var(--s3);
		min-width: 0;
	}
	.card-top :global(.card-poster) {
		flex: none;
		width: 128px;
		border-radius: var(--r-2);
	}
	.card-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.title {
		font-weight: 600;
	}
	.strip {
		display: flex;
		height: 24px;
		overflow: hidden;
		border-radius: var(--r-2);
	}
	.segment {
		display: flex;
		flex-basis: 0;
		align-items: center;
		min-width: 0;
		padding: 0 var(--s1);
		overflow: hidden;
		border-right: 1px solid var(--raised);
		color: var(--media-text);
		font-size: var(--text-xs);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.segment:last-child {
		border-right: 0;
	}
	.actions {
		gap: var(--s1);
	}
	.empty,
	.hint {
		margin: 0;
		border: 1px dashed var(--line-strong);
		border-radius: var(--r-3);
	}
	.empty {
		padding: var(--s5) var(--s4);
	}
	.hint {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s2) var(--s3);
	}
	@container studio (max-width: 767px) {
		.cards {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@container studio (max-width: 639px) {
		.card-top :global(.card-poster) {
			width: 96px;
		}
	}
</style>
