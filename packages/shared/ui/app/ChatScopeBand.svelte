<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** The kinds of place a chat belongs to: each has its tag's icon and tint. */
	export type ChatRoomKind = "workspace" | "project" | "doc" | "prototype" | "canvas" | "goal";

	export const CHAT_SCOPE_ICONS: Record<ChatRoomKind, IconName> = { workspace: "grid", project: "layers", doc: "file-text", prototype: "monitor", canvas: "board", goal: "target" };

	/** The tag's tint per kind: the workspace's in lichen on stone, the others in their status tones. */
	export const CHAT_SCOPE_TAGS: Record<ChatRoomKind, string> = {
		workspace: "bg-accent text-accent-contrast",
		project: "bg-info-bg text-info-text",
		doc: "border border-line bg-bg-subtle text-fg",
		prototype: "bg-accent-subtle text-accent-text",
		canvas: "border border-line bg-bg-subtle text-fg-muted",
		goal: "bg-warn-bg text-warn-text",
	};
</script>

<script lang="ts">
	/*
	 * The band at the top of every chat: whose room it is. The kind's tag, the place's name and, under them, where the
	 * place is (or whose chat it is). The workspace's own room is drawn in the stone of the frame, so it never passes for
	 * a project's. A block's chat has a back arrow to the room it was opened from. The panel's buttons go in `actions`.
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		kind: ChatRoomKind;
		/** The tag's word; the kind's name when left out ("Stat", "Investigation" for rooms drawn as another kind). */
		tag?: string;
		name: string;
		/** Where the place is, from the workspace down to it. */
		path?: { label: string; href?: string }[];
		/** Said instead of a path (the workspace's room): "The workspace's own chat · everyone in Northport Studio". */
		subtitle?: string;
		/** The place's id (a project, a block, a canvas), on the band for tests and tools: `data-chat-place`. */
		placeId?: string | null;
		/** An agent works in the chat shown. */
		live?: boolean;
		/** The back arrow: the room this one was opened from. */
		onback?: () => void;
		/** Taller, for a phone's sheet. */
		sheet?: boolean;
		/** The panel's buttons, at the right of the name. */
		actions?: Snippet;
		/** Beside the name, before the buttons: a page's mark or the state of what the chat is about. */
		extra?: Snippet;
	}

	let { kind, tag, name, path = [], subtitle, placeId = null, live = false, onback, sheet = false, actions, extra }: Props = $props();

	const word = $derived(tag ?? { workspace: "Workspace", project: "Project", doc: "Doc", prototype: "Prototype", canvas: "Canvas", goal: "Goal" }[kind]);
	const stone = $derived(kind === "workspace");
</script>

<div class={["flex flex-none flex-col gap-0.5 border-b border-line bg-surface py-1.5 pl-4 pr-2", stone && "frame-stone", sheet && "min-h-14 justify-center"]} data-chat-header data-chat-band={kind}>
	<div class="flex min-h-8 min-w-0 items-center gap-2">
		{#if onback}
			<span class="-ml-2 flex flex-none" data-chat-back><IconButton label="Back" size={28} onclick={onback}><Icon name="arrow-left" size={16} /></IconButton></span>
		{/if}
		<span class={["inline-flex h-[22px] flex-none items-center gap-1 whitespace-nowrap rounded-control px-1.5 text-small font-bold", CHAT_SCOPE_TAGS[kind]]} data-chat-kind={kind}><Icon name={CHAT_SCOPE_ICONS[kind]} size={13} />{word}</span>
		<h2 class="m-0 min-w-0 flex-1 truncate text-body font-bold" title={name} data-chat-scope data-chat-place={placeId ?? undefined}>{name}</h2>
		{#if live}<span class="size-2 flex-none rounded-full bg-accent-text" aria-hidden="true" data-chat-live></span>{/if}
		{@render extra?.()}
		{@render actions?.()}
	</div>
	{#if subtitle || path.length}
		<div class="flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap text-small text-fg-muted" data-chat-path>
			{#if subtitle}
				<Icon name={CHAT_SCOPE_ICONS[kind]} size={12} class="flex-none" /><span class="truncate">{subtitle}</span>
			{:else}
				{#each path as step, i (i)}
					{#if i > 0}<Icon name="chevron-right" size={12} class="flex-none" />{/if}
					{#if step.href}<a href={step.href} class="truncate text-fg-muted no-underline hover:text-fg">{step.label}</a>{:else}<span class="truncate">{step.label}</span>{/if}
				{/each}
			{/if}
		</div>
	{/if}
</div>
