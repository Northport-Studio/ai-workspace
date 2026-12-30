<script lang="ts">
	/*
	 * An agent's edits to an automation (A60): its bundle's changed files as diff chips ("flow.yaml +6 −1"), with
	 * Keep changes (saved as the next version) and Show in Raw. Problems with the flow on disk say why it cannot be
	 * kept. Stateless: `draft.svelte.ts`.
	 */
	import type { AutomationChanges } from "@yard/shared/contract";
	import { Button, Icon } from "@yard/shared/ui";

	interface Props {
		changes: AutomationChanges;
		/** Who made them ("Claude"). */
		by?: string;
		busy?: boolean;
		/** Raw view of the bundle (the flow editor's Raw, or the folder in Files). */
		rawHref?: string | null;
		onkeep: () => void;
	}

	let { changes, by = "Claude", busy = false, rawHref = null, onkeep }: Props = $props();
</script>

<div class="p-alert info changes" data-agent-changes>
	<div class="p-alert-title"><Icon name="bot" size="sm" />{by} changed this automation</div>
	<div class="p-chips">
		{#each changes.files as file (file.path)}
			<a class="p-chip" data-type="file" href={rawHref ?? undefined} data-agent-change={file.path}>
				<Icon name="file-code" size="sm" /><span class="p-chip-id">{file.path}</span>
				<span class="p-diffstat"><span class="add">+{file.added}</span><span class="del">−{file.removed}</span></span>
			</a>
		{/each}
	</div>
	{#if changes.problems.length}
		<ul class="p-c2 problems">
			{#each changes.problems as problem (problem)}<li>{problem}</li>{/each}
		</ul>
	{/if}
	<div class="p-hstack gap-2">
		<Button variant="primary" size="sm" icon="check" disabled={busy || !changes.flow} onclick={onkeep} data-agent-changes-keep>Keep changes</Button>
		{#if rawHref}<Button variant="ghost" size="sm" icon="code" href={rawHref} data-agent-changes-raw>Show in Raw</Button>{/if}
	</div>
</div>

<style>
	.changes {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.p-alert-title {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.problems {
		margin: 0;
		padding-left: 18px;
	}
</style>
