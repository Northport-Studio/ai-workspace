<script lang="ts" module>
	import type { ComposerAttachItem } from "./Composer.svelte";
	import type { ChatRoomKind } from "./ChatScopeBand.svelte";
	import type { WorkRef } from "./composer/work.ts";

	/** What the composer says of the room it writes to: its chip, its placeholder, the line on what the chat reads. */
	export interface PlaceRoom {
		kind: ChatRoomKind;
		/** The tag's word: "Project", "Doc". */
		tag: string;
		id: string | null;
		name: string;
		placeholder: string;
		/** "Reads **this project**" and what follows (": 2 repositories."). */
		reads: { what: string; after: string };
	}

	/** The attach menu's search: the workspace's things, the place's first. */
	export interface PlaceAttachables {
		items: ComposerAttachItem[];
		refOf: (id: string) => WorkRef | null;
	}
</script>

<script lang="ts">
	/*
	 * The one chat composer: every chat (the sidebar's, a page's, a doc's, a block's) writes through it, so each looks
	 * and attaches the same. The room's own chip comes first in the box and stays; the placeholder names the place; the
	 * attach menu is the same everywhere (this device, a screenshot, a repository, then a search over the workspace);
	 * anything dropped on it from the sidebar or a canvas is attached, and a line under it says what the chat reads.
	 * Everything else is the shared `Composer` as the caller wires it (queue, steer, stop, usage, busy notes).
	 */
	import type { ComponentProps } from "svelte";
	import Icon from "../Icon.svelte";
	import { canvasDrop } from "../dnd/canvas-drop.ts";
	import { dragKinds } from "../dnd/item.ts";
	import { CHAT_SCOPE_ICONS } from "./ChatScopeBand.svelte";
	import Composer, { type ComposerAttachSource, type ComposerChip } from "./Composer.svelte";
	import { refsOfDrop } from "./composer/work.ts";

	type ComposerProps = ComponentProps<typeof Composer>;

	interface Props extends Omit<ComposerProps, "variant" | "chips" | "placeholder" | "attachFrom" | "attachFind" | "accepts" | "ondropdata" | "dropHint" | "dropLabel"> {
		room: PlaceRoom;
		/** The chips of the next message besides the room's own: blocks, docs, links from elsewhere. */
		chips?: ComposerChip[];
		/** Instead of the room's words: the chat is read-only, or someone else's. */
		placeholder?: string;
		/** The attach menu's search: the workspace's things, the place's first. */
		attach?: PlaceAttachables | null;
		/** "A screenshot": left out where the screen cannot be captured. */
		onscreenshot?: () => void;
		/** "A repository": hung from the attach button. Left out, there is no such row. */
		onrepository?: (anchor: HTMLElement) => void;
		/** Rows only this room has, after the repository: a project's "Blocks into this project". */
		sources?: ComposerAttachSource[];
		/** Something was dropped on the box or picked from the attach menu. */
		onrefs: (refs: WorkRef[]) => void;
		/** Drops are taken (the chat can be written in). */
		droppable?: boolean;
	}

	let { room, chips = [], placeholder, attach = null, onscreenshot, onrepository, sources: own = [], onrefs, droppable = true, onattach, disabled, ...rest }: Props = $props();

	const roomChip = $derived<ComposerChip>({ id: `room:${room.kind}:${room.id ?? ""}`, label: room.name, icon: CHAT_SCOPE_ICONS[room.kind], accent: true, fixed: true });
	const dropLabel = $derived(room.kind === "workspace" ? "Drop to attach to this message" : "Drop to attach to this message. It stays where it is; the agent reads a link to it.");

	let zone = $state<HTMLElement>();
	// Blocks dragged from the canvas (pointer drags, not browser ones) are told to it by the canvas (`data-chat-drop`).
	let blocksOver = $state(false);

	const attachButton = () => zone?.querySelector<HTMLElement>("[data-composer-attach]") ?? null;
	const sources = $derived<ComposerAttachSource[]>([
		...(onscreenshot ? [{ id: "screenshot", label: "A screenshot", icon: "image" as const, hint: "⇧⌘S", run: () => onscreenshot() }] : []),
		...(onrepository ? [{ id: "repository", label: "A repository", icon: "repo" as const, run: () => onrepository(attachButton()!) }] : []),
		...own,
	]);
	const find = $derived(attach && droppable ? { place: room.kind === "workspace" ? "In this workspace" : `In this ${room.tag.toLowerCase()}`, items: attach.items, onpick: (id: string) => { const ref = attach.refOf(id); if (ref) onrefs([ref]); } } : null);
</script>

<div class="flex min-w-0 flex-col gap-1.5" data-chat-drop data-place-composer={room.kind} bind:this={zone} use:canvasDrop={{ onover: (on) => (blocksOver = on), ondrop: (refs) => droppable && onrefs(refs) }}>
	<Composer
		{...rest}
		{onattach}
		{disabled}
		variant="chat"
		placeholder={placeholder ?? room.placeholder}
		chips={[roomChip, ...chips]}
		attachFrom={disabled ? [] : sources}
		attachFind={disabled ? null : find}
		accepts={(types) => droppable && dragKinds(types).items}
		ondropdata={(data) => droppable && onrefs(refsOfDrop(data))}
		dropHint={blocksOver && droppable}
		{dropLabel}
	/>
	<p class="m-0 px-0.5 text-small leading-5 text-fg-muted" data-chat-reads>
		<Icon name={CHAT_SCOPE_ICONS[room.kind]} size={13} class="mr-1 inline-block align-[-2px]" />Reads <b class="font-medium text-fg">{room.reads.what}</b>{room.reads.after}{room.kind !== "workspace" && droppable ? " Drop anything here to attach it." : ""}
	</p>
</div>
