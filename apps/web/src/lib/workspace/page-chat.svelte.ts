/**
 * The chat of a page that has one: when it is a column, a sheet or a button, what the button says, its hotkeys. What
 * `PageChat` draws.
 */
import { untrack } from "svelte";
import { formatKeys, hotkeys } from "#lib/hotkeys.svelte.ts";
import { CHAT_DOCK, CHAT_FLOAT, chatDockWidth, chatFloatHeight, chatFloatWidth, type WorkspaceLayout } from "#lib/state/layout.svelte.ts";
import { viewport } from "#lib/state/viewport.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { ChatPin } from "./chat-pin.ts";

export interface PageChatProps {
	session: WorkspaceSession;
	layout: WorkspaceLayout;
	/** The row it shares with the page. */
	rowWidth: number;
	/** A column beside the page (a wide window) instead of a sheet over it. */
	docked: boolean;
	/** A box floating at the bottom right of the page, over it (a canvas tab): never a column, a rail or a sheet. */
	floating?: boolean;
	/** The frame the page and its chat share: what the floating box fits in. */
	frameWidth?: number;
	frameHeight?: number;
	/** The page has a chat of its own: a canvas's, or one pinned by the page. Without one it shows only when asked for. */
	has: boolean;
	place?: string;
	pin?: ChatPin | null;
	/** What a phone's chat field invites. */
	prompt?: string;
}

const KEYS = "Mod+Shift+J";
const COLLAPSE_KEYS = "Mod+Shift+B";

/** Call while the component starts: the effects run for as long as it is there. */
export function pageChat(props: () => PageChatProps) {
	const session = $derived(props().session);
	const layout = $derived(props().layout);
	const has = $derived(props().has);
	const docked = $derived(props().docked);
	const floating = $derived(props().floating ?? false);
	const frameWidth = $derived(props().frameWidth ?? 0);
	const frameHeight = $derived(props().frameHeight ?? 0);
	const pin = $derived(props().pin ?? null);
	const rowWidth = $derived(props().rowWidth);
	const pinContext = $derived(pin?.context ?? null);
	const pinTab = $derived(pinContext ? session.chatPinTab : "chat");
	$effect(() => {
		if (!pinContext && session.chatPinTab !== "chat") session.chatPinTab = "chat";
	});

	// A page's fixed column that no longer fits (Insights below its width) is put away, not laid over the page: its button opens it.
	// A floating box is neither: it opens and closes like any page's chat.
	const sheetInstead = $derived(!floating && !docked && !!pin && pin.side !== "left");
	// Where it fits it is part of the page, and cannot be put away.
	const fixedColumn = $derived(!floating && docked && !!pin && pin.side !== "left");
	$effect(() => {
		if (sheetInstead) untrack(() => layout.chat !== "minimised" && layout.setChat("minimised"));
		else if (fixedColumn) untrack(() => layout.chat !== "open" && layout.setChat("open"));
	});

	const shortcut = formatKeys(KEYS);
	const collapseShortcut = formatKeys(COLLAPSE_KEYS);
	const shownHere = $derived(has || layout.chatAsked);
	const minimised = $derived(layout.chat === "minimised" || !shownHere);
	const collapsible = $derived(docked && !floating && !pin && !minimised);
	$effect(() =>
		hotkeys.register([
			{ keys: KEYS, label: "Put away or open the chat", group: "Workspace", whileTyping: true, when: () => has || layout.chatAsked, run: () => layout.toggleChat() },
			{ keys: COLLAPSE_KEYS, label: "Collapse or show the chat column", group: "Workspace", when: () => collapsible, run: () => layout.toggleChatCollapsed() },
		]),
	);

	const width = $derived(floating ? chatFloatWidth(rowWidth, frameWidth, layout.chatSize) : chatDockWidth(rowWidth, layout.chatSize));
	const maxWidth = $derived(floating ? chatFloatWidth(rowWidth, frameWidth, { dockWidth: CHAT_DOCK.max }) : chatDockWidth(rowWidth, { dockWidth: CHAT_DOCK.max }));
	const floatHeight = $derived(chatFloatHeight(frameHeight));
	let origin = 0;

	// ── The button that opens it, where it is not a column ──────────────
	const tabs = $derived(session.chatTabs);
	const open = $derived(!minimised);
	const agentName = $derived(session.chatScope ? "Project agent" : session.chatCanvasId ? "Sheet agent" : "Agent");
	const running = $derived(!!session.chat?.running);
	const doing = $derived(!session.chat ? null : session.chat.openQuestions ? { word: "Waiting for your answer", said: "is waiting for your answer" } : running ? { word: "Working", said: "is working" } : { word: "Ready", said: "is ready" });
	const unread = $derived(tabs.ordered.reduce((sum, entry) => sum + tabs.unread(entry.id), 0));
	$effect(() => {
		const current = tabs;
		untrack(() => {
			if (!current.loaded) void current.load();
		});
	});
	// What is on screen is read.
	$effect(() => {
		const id = tabs.selectedId;
		if (!open || !id) return;
		void tabs.chats.find((chat) => chat.id === id)?.messages;
		untrack(() => tabs.markSeen(id));
	});

	return {
		shortcut,
		collapseShortcut,
		get session() { return session; },
		get layout() { return layout; },
		get pinContext() { return pinContext; },
		get pinTab() { return pinTab; },
		get minimised() { return minimised; },
		get width() { return width; },
		get min() { return CHAT_DOCK.min; },
		get maxWidth() { return maxWidth; },
		get floatHeight() { return floatHeight; },
		get gap() { return CHAT_FLOAT.gap; },
		get phone() { return viewport.phone; },
		get tabs() { return tabs; },
		get agentName() { return agentName; },
		get running() { return running; },
		get doing() { return doing; },
		get unread() { return unread; },
		startResize() { origin = width; },
		resize(dx: number) { layout.resizeChat(Math.max(CHAT_DOCK.min, Math.min(origin - dx, maxWidth))); },
	};
}
