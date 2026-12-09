<script lang="ts">
	/* Templates: a video's shape kept for the next one (its sections, without the footage); Make one like this. */
	import { Button } from "@yard/shared/ui";
	import type { StudioState } from "./studio.svelte.ts";

	interface Props {
		studio: StudioState;
	}

	let { studio }: Props = $props();
</script>

{#if !studio.templates.length}
	<p class="m-0 rounded-card border border-line px-4 py-6 text-body text-fg-muted" data-studio-templates-empty>No templates yet. Open a video and choose Save as template to keep its shape.</p>
{:else}
	<ul class="m-0 grid list-none grid-cols-2 gap-3 p-0 max-md:grid-cols-1" data-studio-templates>
		{#each studio.templates as t (t.id)}
			<li class="flex flex-col gap-3 rounded-card border border-line bg-bg p-4" data-studio-template={t.id}>
				<span class="text-body font-semibold">{t.title}</span>
				<pre class="m-0 max-h-48 overflow-hidden whitespace-pre-wrap font-sans text-small text-fg-muted">{t.sections}</pre>
				{#if studio.canEdit}
					<div><Button variant="secondary" size="sm" loading={studio.busy === t.id} onclick={() => void studio.makeFromTemplate(t.id)}><span data-studio-make>Make one like this</span></Button></div>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
