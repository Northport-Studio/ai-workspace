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

<li class="flex min-w-0 items-center gap-3 rounded-control px-3 {selected ? 'bg-surface-active' : 'hover:bg-surface-hover'}" data-mod-row={mod.id} aria-current={selected ? "true" : undefined}>
	<button type="button" class="flex min-w-0 flex-1 items-center gap-3 bg-transparent py-2.5 text-left text-fg" onclick={onselect} data-mod-select={mod.id}>
		<span class="flex size-8 flex-none items-center justify-center rounded-control border border-line {mod.source === 'byyard' ? 'bg-bg' : 'bg-accent-subtle'} text-fg-muted"><Icon name={modIcon(mod)} size={16} /></span>
		<span class="flex min-w-0 flex-1 items-center gap-2">
			<span class="min-w-0 truncate text-small"><span class="font-semibold">{mod.name}</span>{#if summary}<span class="text-fg-muted"> · {summary}</span>{/if}</span>
			{#if mod.openDrafts}<Status tone="warn" label={`${mod.openDrafts} draft${mod.openDrafts === 1 ? "" : "s"}`} />{/if}
			{#if mod.problems.length}<Status tone="danger" label={`${mod.problems.length} problem${mod.problems.length === 1 ? "" : "s"}`} />{/if}
		</span>
		<span class="flex flex-none items-center gap-1 max-md:hidden" data-mod-tags>
			{#each tags.tags as tag (tag)}<span class="rounded-control bg-surface px-1.5 py-0.5 text-small text-fg-muted">{tag}</span>{/each}
			{#if tags.more}<span class="rounded-control bg-surface px-1.5 py-0.5 text-small text-fg-muted">+{tags.more}</span>{/if}
		</span>
		<span class="w-[84px] flex-none rounded-control py-1 text-center text-small font-semibold {pill === 'Me' ? 'bg-surface text-fg-muted' : 'bg-accent-subtle text-accent-text'}" data-mod-level>{pill}</span>
	</button>
	<span class="flex flex-none">
		<Toggle checked={toggle.checked} label={`${mod.name} ${toggle.scope === "user" ? "for me" : "in this workspace"}`} disabled={mod.problems.length > 0} onchange={(on) => onturn(toggle.scope, on)} />
	</span>
</li>
