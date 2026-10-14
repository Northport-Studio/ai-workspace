<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** The data type a row carries while it is dragged into a doc: the block's id. */
	export const BLOCK_DRAG_TYPE = "application/x-yard-block";

	export interface BoardNavFile {
		id: string;
		title: string;
		icon: IconName;
		/** A small picture instead of the icon. */
		thumb?: string;
		/** At the right: a size, a branch, "round 4", "open". */
		meta?: string;
		open?: boolean;
		ticked?: boolean;
		/** New in Uploads since the person last looked; or filed by the agent a moment ago. */
		fresh?: boolean;
		/** How deep in its group's folders it is (Research › topic › screenshots). */
		depth?: number;
		/** A folder of the group, not a file: its name and how many it holds. */
		folder?: { count: number };
	}

	export interface BoardNavGroup {
		id: string;
		label: string;
		icon: IconName;
		count: number;
		files: BoardNavFile[];
		folded: boolean;
	}
</script>

<script lang="ts">
	/*
	 * A board's files, inside the board: a panel at the right of the doc page (or a phone's bottom sheet) with a search,
	 * Uploads and its newest files, the library by kind (Repositories, Prototypes, Images, Code excerpts, Specs), and a
	 * drop zone: what is dropped or pasted on it lands in Uploads.
	 */
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		/** The board's name: "Files · <board>" on a phone. */
		board?: string;
		/** A `panel` beside the doc page, or a phone's bottom `sheet` (roomier rows, the board's name in the header). */
		variant?: "panel" | "sheet";
		query: string;
		onquery: (value: string) => void;
		/** Uploads: how many, how many are new, its newest files, and where its page is. */
		uploads: { count: number; fresh: number; href: string; current?: boolean; files?: BoardNavFile[] };
		/** Uploads' row was pressed (its page opens): what is new there has been seen. */
		onuploads?: (event: MouseEvent) => void;
		groups: BoardNavGroup[];
		onfold: (groupId: string) => void;
		onfileopen: (id: string) => void;
		onfiletick: (id: string) => void;
		/** Files dropped, pasted or picked: they land in Uploads. Absent: read-only. */
		onfiles?: (files: File[]) => void;
		/** Rows can be dragged into a doc. */
		draggable?: boolean;
		/** The close button; absent where something else closes it. */
		onclose?: () => void;
	}

	let { board, variant = "panel", query, onquery, uploads, onuploads, groups, onfold, onfileopen, onfiletick, onfiles, draggable = false, onclose }: Props = $props();

	const sheet = $derived(variant === "sheet");
	const row = $derived(sheet ? "min-h-11" : "h-8");
	let over = $state(false);
	let uploadsOpen = $state(true);
	/** The filter: kinds with nothing in them are left out. */
	let hideEmpty = $state(false);
	let picker = $state<HTMLInputElement>();

	function drop(event: DragEvent) {
		const files = [...(event.dataTransfer?.files ?? [])];
		over = false;
		if (!files.length || !onfiles) return;
		event.preventDefault();
		onfiles(files);
	}
	function dragOver(event: DragEvent) {
		if (!onfiles || ![...(event.dataTransfer?.types ?? [])].includes("Files")) return;
		event.preventDefault();
		over = true;
	}
	function dragRow(event: DragEvent, id: string) {
		if (!event.dataTransfer) return;
		event.dataTransfer.setData(BLOCK_DRAG_TYPE, id);
		event.dataTransfer.setData("text/plain", id);
		event.dataTransfer.effectAllowed = "copy";
	}
	function paste(event: ClipboardEvent) {
		const files = [...(event.clipboardData?.files ?? [])];
		if (!files.length || !onfiles) return;
		event.preventDefault();
		onfiles(files);
	}
	function picked(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = [...(input.files ?? [])];
		input.value = "";
		if (files.length) onfiles?.(files);
	}

	const filtered = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const kept = hideEmpty ? groups.filter((group) => group.count > 0) : groups;
		const newest = uploads.files ?? [];
		if (!q) return { groups: kept, uploads: newest };
		const match = (file: BoardNavFile) => file.title.toLowerCase().includes(q);
		return {
			uploads: newest.filter(match),
			groups: kept.map((group) => ({ ...group, folded: false, files: group.files.filter(match) })).filter((group) => group.files.length),
		};
	});
</script>

{#snippet tick(on: boolean, label: string, ontoggle: () => void)}
	<!-- The box is 18px; what a finger can press around it is the row's height. -->
	<button
		type="button"
		role="checkbox"
		aria-checked={on}
		aria-label={`Tick ${label} for the composer`}
		class={["-mx-1 grid flex-none place-items-center self-stretch border-none bg-transparent px-1 py-0", sheet ? "min-w-11" : ""]}
		data-tick={on ? "on" : "off"}
		onclick={(event) => {
			event.stopPropagation();
			ontoggle();
		}}
	>
		<span class={["grid size-[18px] place-items-center rounded-control border", on ? "border-accent bg-accent text-accent-contrast" : "border-line-strong bg-bg"]}>
			{#if on}<Icon name="check" size={12} />{/if}
		</span>
	</button>
{/snippet}

{#snippet fileRow(file: BoardNavFile, indent: number)}
	{#if file.folder}
		<li class={["flex items-center gap-2 rounded-control pr-2 text-small", row]} style="padding-left:{indent + (file.depth ?? 0) * 16}px" data-board-folder={file.id}>
			<Icon name="folder" size={14} class="flex-none text-fg-muted" />
			<span class="min-w-0 flex-1 truncate text-fg">{file.title}</span>
			{#if file.fresh}<span class="flex-none rounded-control bg-accent-subtle px-1.5 text-small font-medium text-accent-text">New</span>{/if}
			<span class="flex-none text-small text-fg-muted">{file.folder.count}</span>
		</li>
	{:else}
		<li
			class={["group flex items-center gap-2 rounded-control pr-2 text-small", row, file.open ? "bg-accent-subtle" : "hover:bg-surface-hover"]}
			style="padding-left:{indent + (file.depth ?? 0) * 16}px"
			draggable={draggable ? "true" : undefined}
			ondragstart={(event) => dragRow(event, file.id)}
			data-board-file={file.id}
			data-open={file.open ? "" : undefined}
		>
			<button type="button" class="flex min-w-0 flex-1 items-center gap-2 self-stretch border-none bg-transparent p-0 text-left" data-file-open onclick={() => onfileopen(file.id)}>
				{#if file.thumb}
					<img src={file.thumb} alt="" class="size-5 flex-none rounded-control border border-line object-cover object-left-top" />
				{:else}
					<Icon name={file.icon} size={14} class="flex-none text-fg-muted" />
				{/if}
				<span class="min-w-0 flex-1 truncate text-fg">{file.title}</span>
			</button>
			{#if file.fresh}
				<span class="flex-none rounded-control bg-accent-subtle px-1.5 text-small font-medium text-accent-text">New</span>
			{:else if file.open}
				<span class="flex-none text-small text-fg-muted">open</span>
			{:else if file.meta}
				<span class="flex-none text-small text-fg-muted">{file.meta}</span>
			{/if}
			<span class={["flex", !file.ticked && !sheet && "opacity-0 focus-within:opacity-100 group-hover:opacity-100"]}>{@render tick(!!file.ticked, file.title, () => onfiletick(file.id))}</span>
		</li>
	{/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class={["flex min-h-0 flex-1 flex-col bg-bg", !sheet && "border-l border-line"]} data-board-files-panel={variant} ondragover={dragOver} ondragleave={() => (over = false)} ondrop={drop} onpaste={paste}>
	<div class={["flex flex-none items-center gap-1 pl-3 pr-1", sheet ? "h-14" : "h-12 border-b border-line"]}>
		<h2 class="m-0 flex min-w-0 flex-1 items-baseline gap-1 truncate text-body font-semibold" data-board-files-title>Files{#if sheet && board}<span class="truncate font-normal text-fg-muted">· {board}</span>{/if}</h2>
		<span class="flex" data-board-files-filter><IconButton label={hideEmpty ? "Show every kind" : "Hide empty kinds"} toggle active={hideEmpty} size={sheet ? 44 : 28} onclick={() => (hideEmpty = !hideEmpty)}><Icon name="filter" size={16} /></IconButton></span>
		{#if onfiles}<span class="flex" data-board-files-upload><IconButton label="Upload files" size={sheet ? 44 : 28} onclick={() => picker?.click()}><Icon name="upload" size={16} /></IconButton></span>{/if}
		{#if onclose}<span class="flex" data-board-files-close><IconButton label="Close the files" size={sheet ? 44 : 28} onclick={onclose}><Icon name="close" size={16} /></IconButton></span>{/if}
	</div>

	<div class="flex-none px-2 pb-1 pt-2">
		<label class={["flex min-w-0 items-center gap-2 rounded-control border border-line-strong bg-surface px-3", sheet ? "h-11" : "h-8"]}>
			<Icon name="search" size={14} class="flex-none text-fg-muted" />
			<input type="search" class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none placeholder:text-fg-muted" placeholder="Find in this board's files" aria-label="Find in this board's files" value={query} oninput={(event) => onquery((event.currentTarget as HTMLInputElement).value)} data-board-find />
		</label>
	</div>

	<nav aria-label="Files" class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden p-2" data-board-files-scroll>
		<div class={["flex items-center rounded-control text-small", row, uploads.current ? "bg-accent text-accent-contrast" : "text-fg hover:bg-surface-hover"]} data-board-uploads-row>
			<button type="button" class={["grid flex-none place-items-center self-stretch border-none bg-transparent p-0", sheet ? "w-8" : "w-6", uploads.current ? "text-accent-contrast" : "text-fg-muted"]} aria-expanded={uploadsOpen} aria-label={uploadsOpen ? "Fold Uploads" : "Unfold Uploads"} onclick={() => (uploadsOpen = !uploadsOpen)}>
				<Icon name={uploadsOpen ? "chevron-down" : "chevron-right"} size={14} />
			</button>
			<a href={uploads.href} class={["flex min-w-0 flex-1 items-center gap-2 self-stretch pr-2 no-underline", uploads.current ? "text-accent-contrast" : "text-fg"]} aria-current={uploads.current ? "page" : undefined} data-board-uploads onclick={onuploads}>
				<Icon name="download" size={14} class="flex-none" />
				<span class="min-w-0 flex-1 truncate font-medium">Uploads</span>
				{#if uploads.fresh}<span class="inline-flex h-5 flex-none items-center rounded-control bg-accent-subtle px-1.5 text-small font-medium text-accent-text" data-uploads-new>{uploads.fresh} new</span>{/if}
				<span class={["flex-none text-small font-normal", uploads.current ? "text-accent-contrast" : "text-fg-muted"]}>{uploads.count}</span>
			</a>
		</div>
		{#if uploadsOpen && filtered.uploads.length}
			<ul class="m-0 flex list-none flex-col gap-px p-0" data-board-uploads-files>
				{#each filtered.uploads as file (file.id)}{@render fileRow(file, sheet ? 40 : 34)}{/each}
			</ul>
		{/if}
		<span class="mx-2 my-1 block h-px flex-none bg-line"></span>
		<ul class="m-0 flex list-none flex-col gap-px p-0" data-board-files>
			{#each filtered.groups as group (group.id)}
				<li class="flex flex-col" data-file-group={group.id}>
					<button type="button" class={["flex items-center gap-2 rounded-control border-none bg-transparent pr-2 text-left text-small hover:bg-surface-hover", row]} aria-expanded={!group.folded} onclick={() => onfold(group.id)}>
						<span class={["grid flex-none place-items-center", sheet ? "w-8" : "w-6"]}><Icon name={group.folded ? "chevron-right" : "chevron-down"} size={14} class="text-fg-muted" /></span>
						<Icon name={group.icon} size={14} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate font-medium text-fg">{group.label}</span>
						<span class="flex-none text-small font-normal text-fg-muted" data-file-group-count>{group.count}</span>
					</button>
					{#if !group.folded}
						<ul class="m-0 flex list-none flex-col gap-px p-0">
							{#each group.files as file (file.id)}{@render fileRow(file, sheet ? 40 : 34)}{/each}
						</ul>
					{/if}
				</li>
			{:else}
				<li class="px-2 py-1 text-small text-fg-muted">{query ? "No file matches." : "No files yet."}</li>
			{/each}
		</ul>
	</nav>

	{#if onfiles}
		<div class="flex-none p-2">
			{#if sheet}
				<button type="button" class="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-control border border-dashed border-line bg-transparent px-2 py-1.5 text-center text-small leading-5 text-fg-muted" data-board-drop onclick={() => picker?.click()}>
					<Icon name="upload" size={14} />Take a photo or pick a file: it lands in Uploads
				</button>
			{:else}
				<div class={["flex min-h-10 items-center justify-center gap-1.5 rounded-control border border-dashed px-2 py-1.5 text-center text-small leading-5", over ? "border-accent bg-accent-subtle text-accent-text" : "border-line text-fg-muted"]} data-board-drop>
					<Icon name="upload" size={14} />Drop or paste: it lands in Uploads
				</div>
			{/if}
		</div>
		<input bind:this={picker} type="file" multiple hidden data-board-files-input onchange={picked} />
	{/if}
</div>
