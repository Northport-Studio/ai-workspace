<script lang="ts">
	/*
	 * The two rooms of a chat panel while a place is open: the workspace's own chats, and the place's. Each side has its
	 * own tabs, so the workspace's chats and a place's never mix in one row.
	 */
	import Icon from "../Icon.svelte";
	import { CHAT_SCOPE_ICONS, type ChatRoomKind } from "./ChatScopeBand.svelte";

	interface Props {
		/** The place's side: "This project", "Dev canvas". */
		label: string;
		/** The place's kind, for its icon. */
		kind: ChatRoomKind;
		side: "workspace" | "place";
		onchange: (side: "workspace" | "place") => void;
	}

	let { label, kind, side, onchange }: Props = $props();
</script>

<div class="mx-2.5 mt-2 flex flex-none gap-0.5 rounded-control border border-line bg-bg p-0.5" role="tablist" aria-label="Chat room" data-chat-rooms>
	{#each [{ id: "workspace" as const, text: "Workspace", icon: CHAT_SCOPE_ICONS.workspace }, { id: "place" as const, text: label, icon: CHAT_SCOPE_ICONS[kind] }] as room (room.id)}
		<button
			type="button"
			role="tab"
			aria-selected={side === room.id}
			class={["flex h-[30px] min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-control border-none px-2 text-body", side === room.id ? "bg-surface-active font-bold text-fg" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg"]}
			data-chat-room={room.id}
			onclick={() => side !== room.id && onchange(room.id)}
		><Icon name={room.icon} size={14} class="flex-none" /><span class="truncate">{room.text}</span></button>
	{/each}
</div>
