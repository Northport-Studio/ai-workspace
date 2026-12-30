<script lang="ts" module>
	import type { NotificationKind } from "./NotificationItem.svelte";

	export interface NotificationRow {
		id: string;
		kind: NotificationKind;
		title: string;
		where?: string;
		text?: string;
		when: string;
		unread: boolean;
		/** What it asked for was done, by anyone: it reads as handled and no longer waits for the person. */
		handled?: boolean;
		/** Today or earlier: the list's two headings. */
		today: boolean;
	}

	/** The list's filters: what is unread, everything, or what waits for the person (a question, a failure). */
	export type NotificationFilter = "unread" | "all" | "needs";
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import NotificationItem from "./NotificationItem.svelte";

	interface Props {
		items: NotificationRow[];
		unread: number;
		filter: NotificationFilter;
		onfilter: (filter: NotificationFilter) => void;
		onselect: (id: string) => void;
		onmarkall: () => void;
		/** Removes every notification. */
		onclear?: () => void;
		/** The gear: where notifications are set up. */
		settingsHref?: string;
		loading?: boolean;
		error?: string | null;
		/** A phone: a close button in the header, and Mark all read at the foot. */
		phone?: boolean;
		onclose?: () => void;
	}

	let { items, unread, filter, onfilter, onselect, onmarkall, onclear, settingsHref, loading = false, error = null, phone = false, onclose }: Props = $props();

	const FILTERS: { id: NotificationFilter; label: string }[] = [
		{ id: "unread", label: "Unread" },
		{ id: "all", label: "All" },
		{ id: "needs", label: "Needs you" },
	];
	const shown = $derived(items.filter((item) => (filter === "unread" ? item.unread : filter === "needs" ? !item.handled && (item.kind === "needs_input" || item.kind === "error") : true)));
	const groups = $derived([
		{ heading: "Today", items: shown.filter((item) => item.today) },
		{ heading: "Earlier", items: shown.filter((item) => !item.today) },
	].filter((group) => group.items.length > 0));
	const EMPTY: Record<NotificationFilter, string> = {
		unread: "Nothing unread. You are told here when an agent finishes, needs your input, or stops with an error.",
		all: "Nothing yet. You are told here when an agent finishes, needs your input, or stops with an error.",
		needs: "Nothing waits for you.",
	};
</script>

<div class="flex min-h-0 flex-1 flex-col" data-notifications-panel>
	<div class={cx("flex flex-none items-center gap-1", phone ? "min-h-14 border-b border-line pl-4 pr-1" : "border-b border-line px-4 pb-2 pt-3")}>
		<h2 class="m-0 flex-1 text-(length:--text-md)/(--lh) font-semibold">Notifications</h2>
		{#if !phone && unread > 0}<button type="button" class="h-8 rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) font-medium text-accent-text hover:bg-(--hover)" data-notifications-read-all onclick={onmarkall}>Mark all as read</button>{/if}
		{#if settingsHref}<a href={settingsHref} class={cx("grid flex-none place-items-center rounded-(--r-2) text-(--text-2) hover:bg-(--hover) hover:text-fg", phone ? "size-11" : "size-8")} aria-label="Notification settings" title="Notification settings" onclick={onclose}><Icon name="settings" size={16} /></a>{/if}
		{#if phone && onclose}<button type="button" class="grid size-11 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg" aria-label="Close" data-sheet-close onclick={onclose}><Icon name="x" size={20} /></button>{/if}
	</div>
	<div class="flex flex-none gap-1 px-3 pt-2" role="tablist" aria-label="Show">
		{#each FILTERS as f (f.id)}
			<button
				type="button"
				role="tab"
				aria-selected={filter === f.id}
				class={cx("inline-flex items-center gap-1.5 rounded-(--r-2) border-none px-3 text-(length:--text-sm)/(--lh)", phone ? "h-10" : "h-8", filter === f.id ? "bg-(--press) font-medium text-fg" : "bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg")}
				data-notifications-filter={f.id}
				onclick={() => onfilter(f.id)}
			>
				{f.label}
				{#if f.id === "unread" && unread > 0}<span class="rounded-full bg-accent px-1.5 font-medium text-accent-contrast">{unread}</span>{/if}
			</button>
		{/each}
	</div>
	<div class="min-h-0 flex-1 overflow-y-auto p-2">
		{#if error}
			<p class="m-0 px-3 py-2 text-(length:--text-sm)/(--lh) text-danger-text">{error}</p>
		{:else if loading && items.length === 0}
			<p class="m-0 px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)">Loading…</p>
		{:else if groups.length === 0}
			<p class="m-0 px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-notifications-empty>{EMPTY[filter]}</p>
		{:else}
			{#each groups as group (group.heading)}
				<p class="m-0 px-3 pb-1 pt-2 text-(length:--text-sm)/(--lh) font-medium text-(--text-2) first:pt-1">{group.heading}</p>
				<ul class="m-0 flex list-none flex-col gap-0.5 p-0">
					{#each group.items as item (item.id)}
						<li data-notification={item.kind}><NotificationItem kind={item.kind} title={item.title} where={item.where} text={item.text} when={item.when} unread={item.unread} handled={item.handled} onselect={() => onselect(item.id)} /></li>
					{/each}
				</ul>
			{/each}
		{/if}
	</div>
	{#if phone ? unread > 0 || (onclear && items.length > 0) : onclear && items.length > 0}
		<div class={cx("flex flex-none items-center gap-2 border-t border-line", phone ? "px-4 py-2" : "px-4 py-2.5")}>
			{#if onclear && items.length > 0}<button type="button" class={cx("rounded-(--r-2) border-none bg-transparent px-0 text-(length:--text-sm)/(--lh) text-(--text-2) hover:text-fg", phone && "min-h-11")} title="Remove every notification" data-notifications-clear onclick={onclear}>Clear all</button>{/if}
			<span class="flex-1"></span>
			{#if phone && unread > 0}<button type="button" class="min-h-11 rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) font-medium text-accent-text" data-notifications-read-all onclick={onmarkall}>Mark all read</button>{/if}
		</div>
	{/if}
</div>
