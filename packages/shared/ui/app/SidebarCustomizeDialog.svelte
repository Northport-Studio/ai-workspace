<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface SidebarCustomizeItem {
		id: string;
		label: string;
		icon: IconName;
		hidden: boolean;
		/** Always shown: it can be moved, not hidden. */
		fixed?: boolean;
	}

	/** A mod's page, and where the person sees it: among the sidebar's places, or in More in workspace. */
	export interface SidebarPlacementItem {
		key: string;
		label: string;
		icon: IconName;
		where: "top" | "more";
		/** Where its mod puts it: named beside the choice. */
		defaultWhere: "top" | "more";
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import DialogFooter from "../controls/DialogFooter.svelte";
	import DialogHeader from "../controls/DialogHeader.svelte";
	import Icon from "../Icon.svelte";
	import Modal from "../Modal.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import Toggle from "../Toggle.svelte";

	interface Props {
		items: SidebarCustomizeItem[];
		/** A row's toggle: `hidden` is the new state. */
		ontoggle: (id: string, hidden: boolean) => void;
		/** Moves a row one place up (`-1`) or down (`1`) among `ids`, the rows as listed. */
		onmove: (ids: string[], id: string, by: -1 | 1) => void;
		/** The mods' pages, each with where it shows. */
		places?: SidebarPlacementItem[];
		/** A page moved to the sidebar (`top`) or into More (`more`). */
		onplace?: (key: string, where: "top" | "more") => void;
		/** "Reset": every section shown, in Yard's order, and every mod's page where its mod puts it. */
		onreset: () => void;
		onclose: () => void;
	}

	let { items, places = [], onplace, ontoggle, onmove, onreset, onclose }: Props = $props();

	const changed = $derived(items.some((item) => item.hidden) || places.some((place) => place.where !== place.defaultWhere));
	const WHERE = [
		{ value: "top", label: "Sidebar" },
		{ value: "more", label: "More" },
	];
</script>

<!-- Which folders Resources shows, and in which order. Hiding one only removes its folder: its things still open by their address and show in Files. -->
<Modal width={420} label="Customize sidebar" {onclose}>
	<DialogHeader title="Customize sidebar" description="Choose which sections the sidebar shows, in which order, and where each mod's page goes. A hidden section's things still open by their address and show in Files." />
	<div class="flex flex-col gap-4 px-5 pb-4">
		<section class="flex flex-col gap-1" aria-label="Sections">
			<h3 class="m-0 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Sections</h3>
			{#each items as row, index (row.id)}
				<div class="flex items-center gap-3 py-1" data-customize-row={row.id}>
					<Icon name={row.icon} size={16} />
					<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) text-fg">{row.label}</span>
					<button type="button" class="grid size-6 place-items-center rounded text-(--text-2) hover:bg-bg-hover disabled:opacity-30" aria-label={`Move ${row.label} up`} disabled={index === 0} onclick={() => onmove(items.map((r) => r.id), row.id, -1)}><Icon name="chevron-up" size={14} /></button>
					<button type="button" class="grid size-6 place-items-center rounded text-(--text-2) hover:bg-bg-hover disabled:opacity-30" aria-label={`Move ${row.label} down`} disabled={index === items.length - 1} onclick={() => onmove(items.map((r) => r.id), row.id, 1)}><Icon name="chevron-down" size={14} /></button>
					{#if row.fixed}<span class="w-9 flex-none"></span>{:else}<Toggle label={`Show ${row.label}`} checked={!row.hidden} onchange={(shown) => ontoggle(row.id, !shown)} />{/if}
				</div>
			{/each}
		</section>
		{#if places.length && onplace}
			<section class="flex flex-col gap-1" aria-label="Pages from mods">
				<h3 class="m-0 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Pages from mods</h3>
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">In the sidebar under Search, or a row of More in workspace (⋯). Right-click a page to move it too.</p>
				{#each places as place (place.key)}
					<div class="flex items-center gap-3 py-1" data-customize-place={place.key} data-where={place.where}>
						<Icon name={place.icon} size={16} />
						<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) text-fg">{place.label}</span>
						<Segmented items={WHERE} value={place.where} onchange={(where) => onplace(place.key, where as "top" | "more")} size="sm" role="radio" label={`Where ${place.label} shows`} />
					</div>
				{/each}
			</section>
		{/if}
	</div>
	<DialogFooter>
		<Button variant="secondary" size="md" disabled={!changed} onclick={onreset}>Reset</Button>
		<Button variant="primary" size="md" onclick={onclose}>Done</Button>
	</DialogFooter>
</Modal>
