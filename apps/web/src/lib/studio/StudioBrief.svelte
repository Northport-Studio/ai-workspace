<script lang="ts">
	/* Design brief: the org's look for videos (fonts, colours, end card, voice), which the Studio agent follows. */
	import { Button, TextArea } from "@yard/shared/ui";
	import type { StudioState } from "./studio.svelte.ts";

	interface Props {
		studio: StudioState;
	}

	let { studio }: Props = $props();

	const FILL = "Write our design brief for videos from the game's art, logo and store page: fonts, colours, the end card, the voice and the music. Keep it short.";
</script>

<section class="flex flex-col gap-3" data-studio-brief>
	<p class="m-0 text-body text-fg-muted">How your videos look and sound. The Studio agent follows it for every video.</p>
	<TextArea value={studio.brief} rows={14} ariaLabel="Design brief" disabled={!studio.canEdit} placeholder="Fonts, colours, the end card, the voice, the music…" oninput={(v) => (studio.brief = v)} />
	{#if studio.canEdit}
		<div class="flex gap-2">
			<Button size="sm" disabled={studio.brief === studio.briefSaved} loading={studio.busy === "brief"} onclick={() => void studio.saveBrief()}><span data-studio-brief-save>Save</span></Button>
			<Button variant="secondary" size="sm" onclick={() => studio.useSuggestion({ id: "brief", label: "", prompt: FILL })}><span data-studio-brief-fill>✦ Fill with AI</span></Button>
		</div>
	{/if}
</section>
