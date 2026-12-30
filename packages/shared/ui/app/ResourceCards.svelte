<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { WorkRef } from "./composer/work.ts";

	/** A row of a card: a doc, a prototype, a repository, a file. */
	export interface ResourceCardRow {
		key: string;
		title: string;
		detail?: string;
		icon: IconName;
		href: string;
		/** What it stands for: the row drags it (into the context, onto Pinned, a project, a doc). */
		ref?: WorkRef;
		mono?: boolean;
	}

	/** A card of the overview: one kind of resource, its count, its newest rows and All. */
	export interface ResourceCard {
		id: string;
		label: string;
		icon: IconName;
		count: number;
		rows: ResourceCardRow[];
		/** "All": where the whole list is. */
		all?: { href?: string; onselect?: () => void };
		/** Files from the computer may be dropped on it (`ondropfiles`): what the drop does, and whether it is busy. */
		drop?: { label: string; busy?: boolean };
		empty?: string;
	}
</script>

<script lang="ts">
	/*
	 * The overview's cards, one per kind of resource (Docs, Prototypes, Sheets, Repositories, Files, Research): a header
	 * with its count and All, then its newest rows. Every row with a ref is a drag source. A card with `drop` takes files
	 * from the computer (the Files card: into `uploads/`). Stateless.
	 */
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import { dragKinds } from "../dnd/item.ts";
	import { setRefDrag } from "./composer/work.ts";

	interface Props {
		cards: ResourceCard[];
		onnavigate: (href: string) => void;
		/** Files from the computer dropped on a card that takes them. */
		ondropfiles?: (card: ResourceCard, files: File[]) => void;
	}

	let { cards, onnavigate, ondropfiles }: Props = $props();

	/** The card files from the computer are held over. */
	let over = $state<string | null>(null);
	const carriesFiles = (event: DragEvent) => dragKinds(event.dataTransfer?.types).files;

	function dragOver(event: DragEvent, card: ResourceCard) {
		if (!card.drop || !ondropfiles || !carriesFiles(event)) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
		over = card.id;
	}

	function drop(event: DragEvent, card: ResourceCard) {
		if (!card.drop || !ondropfiles || !carriesFiles(event)) return;
		event.preventDefault();
		event.stopPropagation();
		over = null;
		const files = [...(event.dataTransfer?.files ?? [])];
		if (files.length) ondropfiles(card, files);
	}

	function go(event: MouseEvent, href: string) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		event.preventDefault();
		onnavigate(href);
	}
</script>

<div class="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4" data-resource-cards>
	{#each cards as card (card.id)}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<section
			class={["relative flex min-w-0 flex-col overflow-hidden rounded-(--r-3) border bg-(--panel)", over === card.id ? "border-dashed border-accent-text" : "border-line"]}
			aria-label={card.label}
			data-resource-card={card.id}
			data-drop={over === card.id ? "files" : undefined}
			ondragover={(event) => dragOver(event, card)}
			ondragleave={(event) => !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null) && over === card.id && (over = null)}
			ondrop={(event) => drop(event, card)}
		>
			<header class="flex h-11 flex-none items-center gap-2 border-b border-line px-3">
				<Icon name={card.icon} size={14} class="flex-none text-(--text-2)" />
				<h3 class="m-0 min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold">{card.label}</h3>
				<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)" data-resource-card-count>{card.count}</span>
				<span class="flex-1"></span>
				{#if card.drop?.busy}<span class="flex flex-none items-center" data-resource-card-busy><Spinner size={12} /></span>{/if}
				{#if card.all?.href}
					<a href={card.all.href} class="flex-none text-(length:--text-sm)/(--lh) text-accent-text no-underline hover:underline" data-resource-card-all={card.id} onclick={(event) => go(event, card.all!.href!)}>All</a>
				{:else if card.all?.onselect}
					<button type="button" class="flex-none border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text hover:underline" data-resource-card-all={card.id} onclick={card.all.onselect}>All</button>
				{/if}
			</header>
			{#if card.rows.length}
				<ul class="m-0 flex list-none flex-col divide-y divide-line p-0">
					{#each card.rows as row (row.key)}
						<li class="min-w-0" data-resource-card-row={row.key}>
							<a
								href={row.href}
								class="flex min-w-0 items-start gap-2 px-3 py-2.5 text-fg no-underline hover:bg-(--hover)"
								draggable={row.ref ? "true" : undefined}
								ondragstart={row.ref ? (event) => setRefDrag(event.dataTransfer, row.ref!) : undefined}
								onclick={(event) => go(event, row.href)}
							>
								{#if row.ref}<span class="mt-0.5 flex flex-none cursor-grab text-(--text-2)" aria-hidden="true"><Icon name="grip-vertical" size={12} /></span>{/if}
								<Icon name={row.icon} size={16} class="mt-0.5 flex-none text-(--text-2)" />
								<span class="flex min-w-0 flex-1 flex-col">
									<span class={["truncate text-(length:--text-md)/(--lh)", row.mono && "font-mono"]} title={row.title}>{row.title}</span>
									{#if row.detail}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{row.detail}</span>{/if}
								</span>
							</a>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="m-0 px-3 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)" data-resource-card-empty>{card.empty ?? "None yet"}</p>
			{/if}
			{#if over === card.id && card.drop}
				<p class="pointer-events-none absolute inset-x-2 bottom-2 m-0 flex items-center gap-1.5 rounded-(--r-2) bg-accent-subtle px-2 py-1.5 text-(length:--text-sm)/(--lh) text-accent-text" data-resource-card-drop={card.id}><Icon name="upload" size={14} class="flex-none" />{card.drop.label}</p>
			{/if}
		</section>
	{/each}
</div>
