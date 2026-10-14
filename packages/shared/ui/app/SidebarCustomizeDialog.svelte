<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface SidebarCustomizeItem {
		id: string;
		label: string;
		icon: IconName;
		hidden: boolean;
		/** "Places" (Monitors, Insights, Apps, Feedback) or "Content" (Docs, Prototypes, Projects, Research). */
		group: "places" | "content";
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import DialogFooter from "../controls/DialogFooter.svelte";
	import DialogHeader from "../controls/DialogHeader.svelte";
	import Icon from "../Icon.svelte";
	import Modal from "../Modal.svelte";
	import Toggle from "../Toggle.svelte";

	interface Props {
		items: SidebarCustomizeItem[];
		/** A row's toggle: `hidden` is the new state. */
		ontoggle: (id: string, hidden: boolean) => void;
		/** Moves a row one place up (`-1`) or down (`1`) among `ids`, the rows of its group as listed. */
		onmove: (ids: string[], id: string, by: -1 | 1) => void;
		/** "Show all". */
		onreset: () => void;
		onclose: () => void;
	}

	let { items, ontoggle, onmove, onreset, onclose }: Props = $props();

	const groups = $derived([
		{ id: "places", label: "Places", rows: items.filter((item) => item.group === "places") },
		{ id: "content", label: "Content", rows: items.filter((item) => item.group === "content") },
	]);
	const anyHidden = $derived(items.some((item) => item.hidden));
</script>

<!-- Which work items the sidebar lists. Hiding one only removes its row: its page still opens and nothing is deleted. -->
<Modal width={420} label="Customize sidebar" {onclose}>
	<DialogHeader title="Customize sidebar" description="Choose what the sidebar lists and in which order. Hidden pages still open by their address." />
	<div class="flex flex-col gap-4 px-5 pb-4">
		{#each groups as group (group.id)}
			<section class="flex flex-col gap-1" aria-label={group.label}>
				<h3 class="m-0 text-small font-medium text-fg-muted">{group.label}</h3>
				{#each group.rows as row, index (row.id)}
					<div class="flex items-center gap-3 py-1" data-customize-row={row.id}>
						<Icon name={row.icon} size={16} />
						<span class="min-w-0 flex-1 truncate text-body text-fg">{row.label}</span>
						<button type="button" class="grid size-6 place-items-center rounded text-fg-muted hover:bg-bg-hover disabled:opacity-30" aria-label={`Move ${row.label} up`} disabled={index === 0} onclick={() => onmove(group.rows.map((r) => r.id), row.id, -1)}><Icon name="chevron-up" size={14} /></button>
						<button type="button" class="grid size-6 place-items-center rounded text-fg-muted hover:bg-bg-hover disabled:opacity-30" aria-label={`Move ${row.label} down`} disabled={index === group.rows.length - 1} onclick={() => onmove(group.rows.map((r) => r.id), row.id, 1)}><Icon name="chevron-down" size={14} /></button>
						<Toggle label={`Show ${row.label}`} checked={!row.hidden} onchange={(shown) => ontoggle(row.id, !shown)} />
					</div>
				{/each}
			</section>
		{/each}
	</div>
	<DialogFooter>
		<Button variant="secondary" size="md" disabled={!anyHidden} onclick={onreset}>Show all</Button>
		<Button variant="primary" size="md" onclick={onclose}>Done</Button>
	</DialogFooter>
</Modal>
