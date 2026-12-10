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
	const HEAD = "m-0 text-small font-semibold text-fg-muted";
</script>

<section class="flex flex-col gap-5" data-studio-brief>
	<div class="flex flex-wrap items-center gap-2">
		<p class="m-0 flex-1 text-body text-fg-muted">Stored with the workspace. Every video the Studio agent makes follows it.</p>
		{#if studio.canEdit}
			<Button variant="secondary" size="sm" onclick={() => studio.ask(FILL)}><span data-studio-brief-fill>✦ Fill gaps with AI</span></Button>
			{#if !editing}<Button variant="secondary" size="sm" onclick={() => (studio.briefEditing = true)}><span data-studio-brief-edit>Edit</span></Button>{/if}
		{/if}
	</div>

	{#if editing}
		<TextArea value={studio.brief} rows={16} ariaLabel="Design brief" disabled={!studio.canEdit} placeholder={EXAMPLE} oninput={(v) => (studio.brief = v)} />
		{#if studio.canEdit}
			<div class="flex gap-2">
				<Button variant="primary" size="sm" disabled={studio.brief === studio.briefSaved} loading={studio.busy === "brief"} onclick={() => void studio.saveBrief().then(() => (studio.briefEditing = false))}><span data-studio-brief-save>Save</span></Button>
				{#if studio.briefSaved.trim()}<Button variant="ghost" size="sm" onclick={() => { studio.brief = studio.briefSaved; studio.briefEditing = false; }}>Cancel</Button>{/if}
			</div>
		{/if}
	{:else}
		<div class="grid grid-cols-2 gap-x-6 gap-y-5 max-md:grid-cols-1">
			{#each parts as part (part.title)}
				<div class={["flex min-w-0 flex-col gap-2", part.swatches.length && "col-span-2 max-md:col-span-1"]} data-studio-brief-part={part.title}>
					<h3 class={HEAD}>{part.title}</h3>
					{#if part.swatches.length}
						<ul class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2 p-0">
							{#each part.swatches as s (s.hex + s.name)}
								<li class="overflow-hidden rounded-card border border-line bg-bg" data-studio-swatch>
									<span class="block h-11" style:background={s.hex}></span>
									<span class="flex flex-col px-2 py-1.5">
										<span class="text-body font-semibold">{s.name}</span>
										<span class="text-small text-fg-muted">{s.hex.toUpperCase()}{s.use ? ` · ${s.use}` : ""}</span>
									</span>
								</li>
							{/each}
						</ul>
					{/if}
					{#if part.words.length}
						<div class="flex flex-wrap gap-1.5">{#each part.words as w (w)}<span class="rounded-full border border-line-strong px-3 text-body leading-7">{w}</span>{/each}</div>
					{/if}
					{#if part.dos.length || part.donts.length}
						<div class="grid grid-cols-2 gap-2">
							{#if part.dos.length}<p class="m-0 rounded-card bg-ok-bg p-2.5 text-body text-ok-text">Do: {part.dos.join(", ")}</p>{/if}
							{#if part.donts.length}<p class="m-0 rounded-card bg-danger-bg p-2.5 text-body text-danger-text">Don't: {part.donts.join(", ")}</p>{/if}
						</div>
					{/if}
					{#if part.text}<p class="m-0 whitespace-pre-wrap text-body text-fg">{part.text}</p>{/if}
				</div>
			{:else}
				<p class="m-0 whitespace-pre-wrap text-body text-fg">{studio.briefSaved}</p>
			{/each}
		</div>
	{/if}
</section>
