<script lang="ts">
	/*
	 * Settings: what the mod's settings file says, and the values set where it is on. Read-only for now: Yard checks
	 * the file but nothing writes an install's settings yet, so the note says where to change them.
	 */
	import { Button, EmptyState, Status } from "@yard/shared/ui";
	import FileView from "./FileView.svelte";
	import Pane from "./Pane.svelte";

	interface Props {
		settings: { path: string | null; text: string; values: { where: string; values: Record<string, unknown> }[] };
		canEdit: boolean;
		editHref: string | null;
	}
	let { settings, canEdit, editHref }: Props = $props();
	const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));
</script>

<div class="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
	<div class="flex min-w-0 flex-col gap-4">
		{#if settings.values.length}
			{#each settings.values as s (s.where)}
				<Pane title={`Settings · ${s.where}`}>
					{#each Object.entries(s.values) as [key, value] (key)}
						<div class="flex gap-3 border-t border-line pt-2 text-(length:--text-sm)/(--lh) first-of-type:border-t-0 first-of-type:pt-0"><span>{key}</span><code class="ml-auto truncate text-(--text-2)">{show(value)}</code></div>
					{/each}
				</Pane>
			{/each}
		{:else}
			<EmptyState title="No settings set">{settings.path ? "Where it is on, it runs with the defaults in its settings file." : "This mod has no settings."}</EmptyState>
		{/if}
		{#if settings.path}
			<Pane title="Settings file" note={settings.path}><FileView text={settings.text} label={settings.path} /></Pane>
		{/if}
	</div>
	<div class="flex min-w-0 flex-col gap-4">
		<Status variant="banner" tone="info" label="Settings are read-only here for now.">Yard checks the settings file, but there is no form to change an install's values yet. Change the defaults in the editor: it opens as a draft to review.</Status>
		{#if canEdit && editHref && settings.path}<Button size="sm" variant="secondary" class="w-fit" href={editHref}>Edit by hand</Button>{/if}
	</div>
</div>
