<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { ReferenceCardTone } from "./ReferenceCard.svelte";

	/** The kinds the picker filters by, in the order of its tabs. */
	export const PICKER_KINDS = [
		{ id: "people", label: "People" },
		{ id: "docs", label: "Docs" },
		{ id: "tasks", label: "Tasks" },
		{ id: "projects", label: "Projects" },
		{ id: "prs", label: "Pull requests" },
		{ id: "files", label: "Files" },
		{ id: "messages", label: "Messages" },
	] as const;
	export type PickerKind = (typeof PICKER_KINDS)[number]["id"] | "other";

	/** What the preview pane shows of the highlighted row. */
	export interface PickerPreview {
		title: string;
		/** `Doc · 6 sections · edited by Mara 2h ago`. */
		meta?: string;
		/** Its first lines, by section when it has them. */
		blocks?: readonly { heading?: string; text: string }[];
		/** A doc's sections, a task's labels: chips under `chipsLabel`. */
		chips?: readonly string[];
		chipsLabel?: string;
		/** Who can open it: `People in #launch can open it.` */
		access?: string;
	}

	/** One row of the picker. */
	export interface PickerEntry {
		id: string;
		kind: PickerKind;
		/** Its group heading: `Docs`, `Tasks`, `Pull requests · atlas`. */
		group: string;
		icon: IconName;
		label: string;
		/** A bold prefix before the label: `T-51`. */
		prefix?: string;
		/** `Task · Jonas`, `Doc section`. */
		meta: string;
		status?: { label: string; tone: ReferenceCardTone } | null;
		preview?: PickerPreview;
	}

	/** The rows a kind tab shows, in the picker's order: what the field moves through with the arrows. */
	export function pickerShown<T extends { kind: string }>(entries: readonly T[], kind: string): T[] {
		return kind === "all" ? [...entries] : entries.filter((e) => e.kind === kind);
	}

	/** The tab after `kind` that has matches (Tab), back to All at the end. */
	export function nextPickerKind(entries: readonly { kind: string }[], kind: PickerKind | "all"): PickerKind | "all" {
		const order: (PickerKind | "all")[] = ["all", ...PICKER_KINDS.map((k) => k.id).filter((k) => entries.some((e) => e.kind === k))];
		return order[(order.indexOf(kind) + 1) % order.length] ?? "all";
	}
</script>

<script lang="ts">
	/*
	 * The `@` picker of a message: what was typed and how many things match, tabs by kind with their counts, the
	 * matches grouped by kind with their status, and a preview of the highlighted one (its first lines, its sections,
	 * who can open it). Enter inserts it, Shift Enter inserts it as a card (a file is attached), Tab goes to the next
	 * kind, Escape closes. Stateless: the field keeps the keys and passes what is highlighted.
	 */
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		/** What was typed after `@`. */
		query: string;
		/** Every match, of every kind; the picker shows those of `kind`. */
		entries: readonly PickerEntry[];
		kind: PickerKind | "all";
		/** The highlighted row among those shown. */
		active: number;
		/** The listbox's id; its rows are `${id}-${i}`. */
		id: string;
		/** Still reading what there is. */
		loading?: boolean;
		onkind: (kind: PickerKind | "all") => void;
		onpick: (entry: PickerEntry, asCard: boolean) => void;
		onhover: (index: number) => void;
	}

	let { query, entries, kind, active, id, loading = false, onkind, onpick, onhover }: Props = $props();

	const TONES: Record<ReferenceCardTone, string> = {
		neutral: "bg-(--hover) text-(--text-2)",
		info: "bg-info-bg text-info-text",
		ok: "bg-ok-bg text-ok-text",
		warn: "bg-warn-bg text-warn-text",
		danger: "bg-danger-bg text-danger-text",
		done: "bg-accent-subtle text-accent-text",
	};

	const counts = $derived(Object.fromEntries(PICKER_KINDS.map((k) => [k.id, entries.filter((e) => e.kind === k.id).length])) as Record<string, number>);
	const shown = $derived(pickerShown(entries, kind));
	const current = $derived(shown[active] ?? null);
	/** The rows with their group headings, in order. */
	const rows = $derived(shown.map((entry, i) => ({ entry, i, heading: i === 0 || shown[i - 1]!.group !== entry.group ? entry.group : null })));

	let list = $state<HTMLElement | null>(null); // ui-state: the rows' scroller, to keep the highlighted row in view
	$effect(() => {
		void active;
		list?.querySelector(`#${CSS.escape(`${id}-${active}`)}`)?.scrollIntoView({ block: "nearest" });
	});
</script>

<div class="absolute inset-x-0 bottom-full z-20 mb-2 flex max-h-[min(440px,60vh)] flex-col overflow-hidden rounded-(--r-2) border border-line bg-(--panel) shadow-overlay" data-reference-picker>
	<div class="flex items-center gap-2 border-b border-line px-3 py-2">
		<Icon name="search" size={14} class="flex-none text-(--text-2)" />
		<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) text-fg" data-picker-query>@{query}</span>
		<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)" data-picker-count>{loading && !entries.length ? "Looking…" : `${entries.length} ${entries.length === 1 ? "match" : "matches"}`}</span>
	</div>
	<div class="flex flex-none gap-1 overflow-x-auto border-b border-line px-2 py-1.5" role="tablist" aria-label="Kinds">
		{#each [{ id: "all" as const, label: "All", n: entries.length }, ...PICKER_KINDS.map((k) => ({ id: k.id, label: k.label, n: counts[k.id] ?? 0 }))] as tab (tab.id)}
			<button
				type="button"
				role="tab"
				aria-selected={kind === tab.id}
				tabindex={-1}
				class={cx("flex flex-none items-center gap-1.5 whitespace-nowrap rounded-(--r-2) border px-2 py-0.5 text-(length:--text-sm)/(--lh)", kind === tab.id ? "border-line-strong bg-(--panel) font-semibold text-fg" : "border-transparent text-fg hover:bg-(--hover)", !tab.n && kind !== tab.id && "text-(--text-2)")}
				onmousedown={(event) => event.preventDefault()}
				onclick={() => onkind(tab.id)}
				data-picker-kind={tab.id}
			>{tab.label}<span class="text-(--text-2)">{tab.n}</span></button>
		{/each}
	</div>
	<div class="flex min-h-0 flex-1">
		<div bind:this={list} class="min-h-0 min-w-0 flex-1 overflow-y-auto p-1.5" role="listbox" {id} aria-label="References">
			{#each rows as { entry, i, heading } (entry.id)}
				{#if heading}<p class="m-0 px-2 pb-1 pt-2 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)" role="presentation">{heading}</p>{/if}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<div
					id="{id}-{i}"
					role="option"
					tabindex={-1}
					aria-selected={i === active}
					class={cx("flex cursor-pointer items-center gap-2.5 rounded-(--r-2) px-2 py-1.5", i === active && "bg-(--press)")}
					onmousedown={(event) => event.preventDefault()}
					onmousemove={() => i !== active && onhover(i)}
					onclick={(event) => onpick(entry, event.shiftKey)}
					data-picker-entry={entry.kind}
				>
					<Icon name={entry.icon} size={14} class="flex-none text-(--text-2)" />
					<span class="min-w-0 flex-1">
						<span class="block truncate text-(length:--text-md)/(--lh) text-fg">{#if entry.prefix}<span class="text-(--text-2)">{entry.prefix}</span>{" "}{/if}{entry.label}</span>
						<span class="block truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{entry.meta}</span>
					</span>
					{#if entry.status}<span class={cx("flex-none rounded-full px-1.5 py-px text-(length:--text-sm)/(--lh) font-medium", TONES[entry.status.tone])} data-picker-status>{entry.status.label}</span>{/if}
				</div>
			{:else}
				<p class="m-0 px-2 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">{loading ? "Looking…" : "Nothing matches."}</p>
			{/each}
		</div>
		{#if current?.preview}
			{@const preview = current.preview}
			<aside class="flex w-[300px] flex-none flex-col gap-2 overflow-y-auto border-l border-line p-3 max-md:hidden" aria-label="Preview" data-picker-preview>
				<p class="flex items-center gap-2 text-(length:--text-md)/(--lh) font-semibold text-fg"><Icon name={current.icon} size={14} class="flex-none text-(--text-2)" /><span class="min-w-0 truncate">{preview.title}</span></p>
				{#if preview.meta}<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">{preview.meta}</p>{/if}
				{#if preview.blocks?.length}
					<div class="flex flex-col gap-1.5 rounded-(--r-2) bg-(--hover) p-2.5 text-(length:--text-sm)/(--lh)">
						{#each preview.blocks as block, b (b)}
							<div>
								{#if block.heading}<p class="font-semibold text-fg">{block.heading}</p>{/if}
								<p class="line-clamp-3 text-(--text-2)">{block.text}</p>
							</div>
						{/each}
					</div>
				{/if}
				{#if preview.chips?.length}
					{#if preview.chipsLabel}<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">{preview.chipsLabel}</p>{/if}
					<div class="flex flex-wrap gap-1">
						{#each preview.chips as chip, c (c)}<span class="rounded-(--r-2) border border-line px-1.5 py-0.5 text-(length:--text-sm)/(--lh) text-fg">{chip}</span>{/each}
					</div>
				{/if}
				{#if preview.access}<p class="mt-auto pt-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{preview.access}</p>{/if}
			</aside>
		{/if}
	</div>
	<div class="flex flex-none items-center gap-4 border-t border-line px-3 py-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-picker-keys>
		<span><kbd class="font-sans">↵</kbd> insert</span>
		<span><kbd class="font-sans">⇧↵</kbd> {current?.kind === "files" ? "attach the file" : "insert as card"}</span>
		<span><kbd class="font-sans">Tab</kbd> next kind</span>
		<span class="ml-auto"><kbd class="font-sans">Esc</kbd> close</span>
	</div>
</div>
