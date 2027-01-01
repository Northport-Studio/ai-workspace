<script lang="ts">
	/*
	 * The org's Chat (plan W36, spec 2.9): the list of channels, DMs and agents beside the open conversation (and its
	 * thread). ⌥↑/⌥↓ walk the list (with ⇧, the unread ones only); Esc closes the thread. Pane's list/detail
	 * (`.p-ld`) fits them to the room Chat has: an open thread takes the list's place in a narrow window, and on a
	 * phone the list shows first and a conversation takes the whole screen.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import ChatSidebar from "#lib/chat-web/ChatSidebar.svelte";
	import { ChatSystem, setChat } from "#lib/chat-web/chat.svelte.ts";
	import { hueOf, getShellState } from "#lib/shell/shell.svelte.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { writeText } from "@yard/shared/ui/dnd/clipboard.ts";

	let { children } = $props();

	const shell = getShellState();
	const orgs = getOrgState();
	const panel = getPanelState();

	const chat = setChat(
		new ChatSystem({
			org: () => shell?.org ?? null,
			me: () => (auth.user ? { id: auth.user.id, name: auth.user.name || auth.user.email } : null),
			projects: () => (shell?.projects ?? []).map((p) => ({ id: p.id, key: p.key ?? null, name: p.name, hue: hueOf(p.colour) })),
			people: () => orgs.members.map((m) => ({ id: m.userId, name: m.name })),
			goto: (href, options) => void goto(href, { replaceState: options?.replaceState }),
			notify: (text, tone, action) => void toasts.show(text, tone, action),
			copy: (text) =>
				writeText(text).catch((err: unknown) => {
					toasts.show("Could not copy to the clipboard", "error");
					throw err;
				}),
			ask: () => panel?.ask(),
			storage: typeof localStorage === "undefined" ? null : localStorage,
		}),
	);

	$effect(() => {
		if (!shell?.org?.id || !auth.user?.id) return;
		return untrack(() => chat.start());
	});

	// My agent DMs live in the projects: list them again once the projects are there (after a reload) or change.
	const projectIds = $derived((shell?.projects ?? []).map((p) => p.id).join());
	$effect(() => {
		if (!projectIds || !auth.user?.id) return;
		untrack(() => void chat.loadAgentDms());
	});

	// A conversation is open: on a phone the list steps aside.
	const open = $derived(!!page.params.conversation || !!page.params.chat);

	function keydown(event: KeyboardEvent) {
		if (event.altKey && !event.metaKey && !event.ctrlKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
			event.preventDefault();
			chat.step(event.key === "ArrowUp" ? -1 : 1, event.shiftKey);
			return;
		}
		if (event.key === "Escape" && !event.defaultPrevented && chat.thread) {
			const target = event.target as HTMLElement | null;
			if (target?.closest("[role=dialog], [role=menu], .p-popover")) return;
			event.preventDefault();
			chat.closeThread();
		}
	}
</script>

<svelte:window onkeydown={keydown} />
<svelte:head><title>Chat · Yard</title></svelte:head>

<div class="p-ld" class:is-open={open} data-chat>
	<ChatSidebar {chat} />
	<div class="p-ld-detail">{@render children()}</div>
</div>
