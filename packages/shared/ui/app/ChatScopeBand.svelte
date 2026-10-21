<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** The kinds of place a chat belongs to: each has its own room of chats. */
	export type ChatPlaceKind = "workspace" | "project" | "doc" | "prototype" | "canvas" | "goal" | "block";

	/** The tag of each kind: its word and icon, the same in the band, the chip of the place and All chats. */
	export const CHAT_PLACE: Record<ChatPlaceKind, { label: string; icon: IconName }> = {
		workspace: { label: "Workspace", icon: "grid" },
		project: { label: "Project", icon: "layers" },
		doc: { label: "Doc", icon: "file-text" },
		prototype: { label: "Prototype", icon: "monitor" },
		canvas: { label: "Canvas", icon: "board" },
		goal: { label: "Goal", icon: "target" },
		block: { label: "Block", icon: "square-dashed" },
	};

	/** One side of the room switch: the workspace's chats, or the place's own. */
	export interface ChatRoom {
		id: string;
		label: string;
		icon: IconName;
	}
</script>

<script lang="ts">
	/*
	 * The head of every chat: whose room it is. The kind's tag (Workspace, Project, Doc, Prototype, Canvas, Goal), the
	 * place's name and its path. The workspace's band is the stone of the frame, so its chats never pass for a place's.
	 * Under it, when the page is a place of its own, the switch between the workspace's room and the place's.
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		kind: ChatPlaceKind;
		/** The place's name: the workspace's, the project's, the doc's. */
		title: string;
		/** The tag's word instead of the kind's: "Investigation", "Insights". */
		tag?: string;
		/** Where the place is, from the workspace down: `["useyard.app", "Work", "Fix invite emails"]`. */
		path?: string[];
		/** Said in place of the path: "The workspace's own chat · everyone in Northport Studio". */
		note?: string;
		/** A block's chat opened from the block: the arrow goes back to the room it was opened from. */
		onback?: () => void;
		/** The agent of the chat shown is at work. */
		live?: boolean;
		/** The head's buttons (terminal, more, collapse, minimise), at its right. */
		actions?: Snippet;
		/** Workspace | this place. Left out (or with one room), there is no switch. */
		rooms?: ChatRoom[];
		room?: string;
		onroom?: (id: string) => void;
		/** A phone's sheet: a taller head. */
		tall?: boolean;
	}

	let { kind, title, tag: word, path = [], note, onback, live = false, actions, rooms = [], room, onroom, tall = false }: Props = $props();

	const tag = $derived(CHAT_PLACE[kind]);
	const label = $derived(word ?? tag.label);
	const stone = $derived(kind === "workspace");
</script>

<div class="flex flex-none flex-col" data-chat-scope-band={kind}>
	<div class={cx("flex flex-col gap-0.5 border-b border-line py-2 pl-4 pr-2", stone ? "frame-stone bg-bg text-fg" : "bg-surface", tall && "min-h-14")} data-chat-header>
		<div class="flex min-h-8 min-w-0 items-center gap-2">
			{#if onback}<span class="-ml-2 flex flex-none" data-chat-back><IconButton label="Back" size={28} onclick={onback}><Icon name="arrow-left" size={16} /></IconButton></span>{/if}
			{#if live}<span class="size-2 flex-none rounded-full bg-accent-text" aria-hidden="true" data-chat-live></span>{/if}
			<span
				class={cx(
					"inline-flex h-[22px] flex-none items-center gap-1 rounded-control px-[7px] text-small font-bold",
					kind === "workspace" && "bg-accent text-accent-contrast",
					kind === "project" && "bg-info-bg text-info-text",
					kind === "prototype" && "bg-accent-subtle text-accent-text",
					kind === "goal" && "bg-warn-bg text-warn-text",
					(kind === "doc" || kind === "canvas" || kind === "block") && "border border-line bg-bg-subtle text-fg",
				)}
				data-chat-kind={kind}><Icon name={tag.icon} size={13} />{label}</span
			>
			<h2 class="m-0 min-w-0 flex-1 truncate text-body font-bold" {title} data-chat-scope>{title}</h2>
			{#if actions}<span class="flex flex-none items-center gap-0.5">{@render actions()}</span>{/if}
		</div>
		{#if note}
			<p class="m-0 flex min-w-0 items-center gap-1 truncate text-small text-fg-muted" data-chat-scope-note><Icon name={tag.icon} size={12} class="flex-none" /><span class="truncate">{note}</span></p>
		{:else if path.length}
			<nav aria-label="Where this chat is" class="flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap text-small text-fg-muted" data-chat-scope-path>
				{#each path as part, i (i)}
					{#if i > 0}<Icon name="chevron-right" size={12} class="flex-none" />{/if}
					<span class={cx("truncate", i === path.length - 1 && "min-w-0")}>{part}</span>
				{/each}
			</nav>
		{/if}
	</div>
	{#if rooms.length > 1}
		<div role="tablist" aria-label="Chat room" class="mx-2.5 mt-2 flex gap-0.5 rounded-control border border-line bg-bg p-0.5" data-chat-rooms>
			{#each rooms as option (option.id)}
				<button
					type="button"
					role="tab"
					aria-selected={option.id === room}
					class={cx("flex h-[30px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-control border-none text-small", option.id === room ? "bg-surface-active font-bold text-fg" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg")}
					data-chat-room={option.id}
					onclick={() => option.id !== room && onroom?.(option.id)}
				>
					<Icon name={option.icon} size={14} class="flex-none" /><span class="truncate">{option.label}</span>
				</button>
			{/each}
		</div>
	{/if}
</div>
