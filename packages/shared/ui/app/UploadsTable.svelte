<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One upload of a board, as its Uploads page lists it. */
	export interface UploadRow {
		id: string;
		name: string;
		/** The kind in a word, on the tile: "PNG", "PDF". */
		kind: string;
		icon: IconName;
		thumb?: string;
		/** "PNG · 1.4 MB", "M4A · 18 MB · transcribed". */
		detail: string;
		/** "Composer, asking on Launch", "Dropped on the side". */
		cameFrom: string;
		/** "Chat · Questions", "Project · Hero copy", "Not used yet". */
		usedIn: string;
		/** Moved already: where to ("In Images"). The row is dimmed. */
		moved: string | null;
		uploading?: boolean;
	}
</script>

<script lang="ts">
	import DragHandle from "../resource/DragHandle.svelte";
	import { resourceDrag } from "../resource/view.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		days: { day: string; rows: UploadRow[] }[];
		selected: ReadonlySet<string>;
		ontoggle: (id: string) => void;
		/** "Move to…" on a row; absent for someone who may not move. */
		onmove?: (id: string, anchor: HTMLElement) => void;
		/** "Delete" on a row; absent for someone who may not delete. */
		ondelete?: (id: string) => void;
		onopen?: (id: string) => void;
		/** A phone: name and came-from stacked, no columns. */
		compact?: boolean;
		empty?: string;
	}

	let { days, selected, ontoggle, onmove, ondelete, onopen, compact = false, empty = "Nothing uploaded yet." }: Props = $props();
</script>

<div class="flex flex-col" data-uploads-table>
	{#if !compact}
		<div class="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_148px] items-center gap-3 border-b border-line px-3 pb-2 pl-[58px] text-small text-fg-muted" aria-hidden="true">
			<span>Name</span><span>Came from</span><span>Used in</span><span></span>
		</div>
	{/if}
	{#each days as group (group.day)}
		<h3 class="m-0 px-3 pb-1 pt-4 text-small font-semibold text-fg" data-upload-day={group.day}>{group.day}</h3>
		<ul class="m-0 flex list-none flex-col p-0">
			{#each group.rows as row (row.id)}
				{@const on = selected.has(row.id)}
				<li class={["group relative cursor-grab border-b border-line", on && "bg-accent-subtle", row.moved && "opacity-60"]} {...resourceDrag({ kind: "upload", id: row.id, label: row.name })} data-upload-row={row.id} data-moved={row.moved ? "" : undefined}>
					<div class={compact ? "flex items-center gap-3 px-3 py-2" : "grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_148px] items-center gap-3 px-3 py-2"}>
						<span class="flex min-w-0 items-center gap-3">
							<button type="button" role="checkbox" aria-checked={on} aria-label={`Select ${row.name}`} class={["grid size-[18px] flex-none place-items-center rounded-control border p-0", on ? "border-accent bg-accent text-accent-contrast" : "border-line-strong bg-bg"]} onclick={() => ontoggle(row.id)}>{#if on}<Icon name="check" size={12} />{/if}</button>
							{#if row.thumb}<img src={row.thumb} alt="" class="size-9 flex-none rounded-control border border-line object-cover object-top" />{:else}<span class="grid size-9 flex-none place-items-center rounded-control bg-surface-hover text-small font-bold text-fg-muted">{#if row.kind}{row.kind.slice(0, 4)}{:else}<Icon name={row.icon} size={14} />{/if}</span>{/if}
							<button type="button" class="flex min-w-0 flex-1 flex-col border-none bg-transparent p-0 text-left" onclick={() => onopen?.(row.id)}>
								<span class="truncate text-body font-medium text-fg">{row.name}</span>
								<span class="truncate text-small text-fg-muted">{row.uploading ? "Uploading…" : row.detail}{compact ? ` · ${row.cameFrom}` : ""}</span>
							</button>
						</span>
						{#if !compact}
							<span class="truncate text-small text-fg" data-came-from>{row.cameFrom}</span>
							<span class={["truncate text-small", row.usedIn === "Not used yet" ? "text-fg-muted" : "text-fg"]} data-used-in>{row.usedIn}</span>
						{/if}
						<span class="flex flex-none items-center justify-end gap-1">
							{#if row.moved}
								<span class="truncate text-small text-fg-muted" data-moved-to>{row.moved}</span>
							{:else if onmove}
								<button type="button" class="inline-flex h-8 items-center gap-1.5 rounded-control border border-line bg-bg px-2.5 text-small text-fg hover:bg-surface-hover" data-move-row onclick={(event) => onmove(row.id, event.currentTarget as HTMLElement)}><Icon name="folder" size={14} />Move to…</button>
							{/if}
							{#if ondelete}
								<button type="button" class="grid size-8 flex-none place-items-center rounded-control border-none bg-transparent p-0 text-fg-muted hover:bg-surface-hover hover:text-danger-text" aria-label={`Delete ${row.name}`} title="Delete" data-delete-row onclick={() => ondelete(row.id)}><Icon name="trash" size={14} /></button>
							{/if}
						</span>
					</div>
				<DragHandle />
				</li>
			{/each}
		</ul>
	{:else}
		<p class="m-0 px-3 py-6 text-body text-fg-muted" data-uploads-empty>{empty}</p>
	{/each}
</div>
