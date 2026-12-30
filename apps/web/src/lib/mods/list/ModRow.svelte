<script lang="ts">
	/*
	 * One mod on the Mods page: its icon, name and one line, where it shows up (tags), whom its switch is for (Org,
	 * Workspace or Me) and the one switch. Clicking the row selects it for the panel beside the list.
	 */
	import type { ModSummary } from "@yard/shared/contract";
	import { Icon, Status, Toggle } from "@yard/shared/ui";
	import { levelPill, modIcon, rowSummary, rowSwitch, rowTags, type ModLevel } from "./mods-list.ts";

	interface Props {
		mod: ModSummary;
		selected: boolean;
		canEdit: boolean;
		projectName?: string | null;
		onselect: () => void;
		onturn: (scope: ModLevel, on: boolean) => void;
	}

	let { mod, selected, canEdit, projectName = null, onselect, onturn }: Props = $props();

	const tags = $derived(rowTags(mod));
	const toggle = $derived(rowSwitch(mod, canEdit));
	const pill = $derived(levelPill(mod));
	const summary = $derived(rowSummary(mod, projectName));
</script>

<!-- Pane's `.p-row` in a `.p-list`: the kind tile, name and one line, where it shows up, whom its switch is for, the switch. -->
<li class={["p-row tall mod-row", selected && "is-selected"]} data-mod-row={mod.id} aria-current={selected ? "true" : undefined}>
	<button type="button" class="mod-select" onclick={onselect} data-mod-select={mod.id}>
		<span class={["p-kind sm", mod.source === "byyard" ? "k-repo" : "k-auto"]}><Icon name={modIcon(mod)} size="sm" class="p-i" /></span>
		<span class="p-row-main">
			<span class="p-row-title p-ell">{mod.name}</span>
			{#if summary}<span class="p-row-sub p-ell">{summary}</span>{/if}
		</span>
		{#if mod.openDrafts}<Status tone="warn" label={`${mod.openDrafts} draft${mod.openDrafts === 1 ? "" : "s"}`} />{/if}
		{#if mod.problems.length}<Status tone="danger" label={`${mod.problems.length} problem${mod.problems.length === 1 ? "" : "s"}`} />{/if}
		<span class="p-chips mod-tags" data-mod-tags>
			{#each tags.tags as tag (tag)}<span class="p-badge">{tag}</span>{/each}
			{#if tags.more}<span class="p-badge">+{tags.more}</span>{/if}
		</span>
		<span class={["p-badge mod-level", pill !== "Me" && "accent"]} data-mod-level>{pill}</span>
	</button>
	<Toggle checked={toggle.checked} label={`${mod.name} ${toggle.scope === "user" ? "for me" : "in this workspace"}`} disabled={mod.problems.length > 0} onchange={(on) => onturn(toggle.scope, on)} />
</li>

<style>
	.mod-row {
		gap: var(--s3);
	}
	.mod-select {
		display: flex;
		flex: 1;
		min-width: 0;
		align-items: center;
		gap: var(--s3);
		padding: 0;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.mod-tags {
		flex: none;
		flex-wrap: nowrap;
	}
	.mod-level {
		flex: none;
		min-width: 72px;
		justify-content: center;
	}
	@media (max-width: 767px) {
		.mod-tags {
			display: none;
		}
	}
</style>
