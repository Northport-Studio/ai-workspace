<script lang="ts">
	/*
	 * Design brief: the org's look and sound for videos, which the Studio agent follows. Read from the brief's own
	 * sections: Colour as swatches, Tone as words with its Do and Don't, the rest as text; Edit shows the text itself.
	 */
	import { Button, TextArea } from "@yard/shared/ui";
	import { briefParts } from "@yard/web/lib/studio/studio.ts";
	import type { StudioState } from "./studio.svelte.ts";

	interface Props {
		studio: StudioState;
	}

	let { studio }: Props = $props();

	const FILL = "Fill the gaps in our design brief for videos from the game's art, logo and store page: colours, type, the end card, the tone and the sound. Keep it short.";
	const parts = $derived(briefParts(studio.briefSaved));
	const editing = $derived(studio.briefEditing || !studio.briefSaved.trim());
	// tokens-allow: an example of the brief's own swatch syntax, not a colour the page uses
	const EXAMPLE = "## Colour\n- Night #0D1B2A background\n\n## Tone\n- Moody\nDo: slow pushes\nDon't: memes";
</script>

<section class="p-vstack brief" data-studio-brief>
	<div class="brief-head">
		<p class="p-c2 p-grow">Stored with the workspace. Every video the Studio agent makes follows it.</p>
		{#if studio.canEdit}
			<Button variant="secondary" size="sm" icon="bot" onclick={() => studio.ask(FILL)}><span data-studio-brief-fill>Fill gaps with AI</span></Button>
			{#if !editing}<Button variant="secondary" size="sm" icon="pencil" onclick={() => (studio.briefEditing = true)}><span data-studio-brief-edit>Edit</span></Button>{/if}
		{/if}
	</div>

	{#if editing}
		<TextArea value={studio.brief} rows={16} ariaLabel="Design brief" disabled={!studio.canEdit} placeholder={EXAMPLE} oninput={(v) => (studio.brief = v)} />
		{#if studio.canEdit}
			<div class="p-hstack">
				<Button variant="primary" size="sm" disabled={studio.brief === studio.briefSaved} loading={studio.busy === "brief"} onclick={() => void studio.saveBrief().then(() => (studio.briefEditing = false))}><span data-studio-brief-save>Save</span></Button>
				{#if studio.briefSaved.trim()}<Button variant="ghost" size="sm" onclick={() => { studio.brief = studio.briefSaved; studio.briefEditing = false; }}>Cancel</Button>{/if}
			</div>
		{/if}
	{:else}
		<div class="parts">
			{#each parts as part (part.title)}
				<div class={["p-vstack part", part.swatches.length && "wide"]} data-studio-brief-part={part.title}>
					<h3 class="p-c2 p-sm part-head">{part.title}</h3>
					{#if part.swatches.length}
						<ul class="swatches">
							{#each part.swatches as s (s.hex + s.name)}
								<li class="p-card swatch" data-studio-swatch>
									<span class="swatch-colour" style:background={s.hex}></span>
									<span class="swatch-text">
										<span class="strong">{s.name}</span>
										<span class="p-c2 p-sm">{s.hex.toUpperCase()}{s.use ? ` · ${s.use}` : ""}</span>
									</span>
								</li>
							{/each}
						</ul>
					{/if}
					{#if part.words.length}
						<div class="p-chips">{#each part.words as w (w)}<span class="p-badge outline word">{w}</span>{/each}</div>
					{/if}
					{#if part.dos.length || part.donts.length}
						<div class="dos">
							{#if part.dos.length}<p class="do">Do: {part.dos.join(", ")}</p>{/if}
							{#if part.donts.length}<p class="dont">Don't: {part.donts.join(", ")}</p>{/if}
						</div>
					{/if}
					{#if part.text}<p class="text">{part.text}</p>{/if}
				</div>
			{:else}
				<p class="text">{studio.briefSaved}</p>
			{/each}
		</div>
	{/if}
</section>

<style>
	.brief {
		gap: var(--s4);
	}
	.brief-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
	}
	.brief-head p {
		margin: 0;
		min-width: 200px;
	}
	.parts {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s5) var(--s5);
	}
	.part {
		gap: var(--s2);
		min-width: 0;
	}
	.part.wide {
		grid-column: 1 / -1;
	}
	.part-head {
		margin: 0;
		font-weight: 600;
	}
	.strong {
		font-weight: 600;
	}
	.swatches {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(136px, 1fr));
		gap: var(--s2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.swatch {
		overflow: hidden;
	}
	.swatch-colour {
		display: block;
		height: 44px;
	}
	.swatch-text {
		display: flex;
		flex-direction: column;
		padding: var(--s1) var(--s2) var(--s2);
	}
	.word {
		height: 24px;
		padding: 0 var(--s3);
		font-size: var(--text-md);
	}
	.dos {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s2);
	}
	.do,
	.dont {
		margin: 0;
		padding: var(--s2) var(--s3);
		border-radius: var(--r-3);
	}
	.do {
		background: var(--success-soft);
		color: var(--success-text);
	}
	.dont {
		background: var(--danger-soft);
		color: var(--danger-text);
	}
	.text {
		margin: 0;
		white-space: pre-wrap;
	}
	@container studio (max-width: 767px) {
		.parts {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
