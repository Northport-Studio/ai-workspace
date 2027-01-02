<script lang="ts">
	/*
	 * The menu a right-click on a thread's row opens, at the pointer: what the row and the open thread's toolbar offer,
	 * for that thread, without opening it.
	 */
	import { Menu, MenuDivider, MenuItem, type InboxRowAct } from "@yard/shared/ui";
	import type { MenuPoint } from "@yard/shared/ui/controls/context-menu.ts";
	import type { InboxThread } from "@yard/shared/contract";
	import { aboutItemOf, unread } from "./inbox-model.ts";
	import type { InboxSystem } from "./inbox.svelte.ts";

	interface Props {
		inbox: InboxSystem;
		thread: InboxThread;
		/** What its offers let one do right here (Approve, an answer, Retry), as on the row. */
		acts: readonly InboxRowAct[];
		anchor: HTMLElement;
		point?: MenuPoint;
		onact: (id: string) => void;
		/** Opens a page in a tab of its own. */
		onopentab?: (href: string) => void;
		oncopylink: (thread: InboxThread) => void;
		onclose: () => void;
	}

	let { inbox, thread: t, acts, anchor, point, onact, onopentab, oncopylink, onclose }: Props = $props();

	const item = $derived(aboutItemOf(t));
	const snoozed = $derived(!!t.entry?.snoozedUntil || !!t.entry?.snoozeCondition);

	/** Closes the menu, then does it. */
	const pick = (run: () => unknown) => () => {
		onclose();
		void run();
	};
</script>

<Menu {anchor} {point} label="{t.subject}: actions" class="p-ctx" {onclose}>
	<MenuItem icon="panel-right" shortcut="O" onselect={pick(() => inbox.open(t.id))}>Open</MenuItem>
	{#if item && onopentab}<MenuItem icon="external-link" onselect={pick(() => onopentab(inbox.hrefOf(item)))}>Open its item in a new tab</MenuItem>{/if}
	{#if acts.length}
		<MenuDivider />
		{#each acts as a (a.id)}<MenuItem icon={a.icon} onselect={pick(() => onact(a.id))}>{a.label}</MenuItem>{/each}
	{/if}
	<MenuDivider />
	{#if t.entry}
		<MenuItem icon="circle-check" shortcut="D" onselect={pick(() => inbox.done(t.id))}>Done</MenuItem>
		{#if unread(t)}<MenuItem icon="mail-open" shortcut="M" onselect={pick(() => inbox.mark(t.id, "read"))}>Mark read</MenuItem>
		{:else}<MenuItem icon="mail" shortcut="U" onselect={pick(() => inbox.mark(t.id, "unread"))}>Mark unread</MenuItem>{/if}
		{#if t.entry.archivedAt}<MenuItem icon="archive-restore" onselect={pick(() => inbox.unarchive(t.id))}>Move to the inbox</MenuItem>
		{:else}<MenuItem icon="archive" shortcut="E" onselect={pick(() => inbox.archive(t.id))}>Archive</MenuItem>{/if}
		{#if snoozed}<MenuItem icon="alarm-clock" onselect={pick(() => inbox.unsnooze(t.id))}>Stop snoozing</MenuItem>{/if}
		<MenuItem icon="alarm-clock" submenuLabel="Snooze">
			Snooze
			{#snippet submenu()}
				{#each inbox.snoozeChoices(t.id) as c (c.id)}<MenuItem hint={c.hint} onselect={pick(() => inbox.snooze(t.id, c))}>{c.label}</MenuItem>{/each}
			{/snippet}
		</MenuItem>
		<MenuItem icon="folder" submenuLabel="Move to">
			Move to
			{#snippet submenu()}
				<MenuItem icon="inbox" checked={!t.entry?.folderId} onselect={pick(() => inbox.file(t.id, null))}>Inbox</MenuItem>
				{#each inbox.folders as f (f.id)}<MenuItem icon="folder" checked={t.entry?.folderId === f.id} onselect={pick(() => inbox.file(t.id, f.id))}>{f.name}</MenuItem>{/each}
			{/snippet}
		</MenuItem>
		<MenuDivider />
	{/if}
	{#if !t.aboutItemId}<MenuItem icon="circle-dot" onselect={pick(() => inbox.toItem(t.id))}>Create item</MenuItem>{/if}
	<MenuItem icon="check" shortcut="X" onselect={pick(() => inbox.toggle(t.id))}>{inbox.selected.has(t.id) ? "Deselect" : "Select"}</MenuItem>
	<MenuItem icon="link" onselect={pick(() => oncopylink(t))}>Copy link</MenuItem>
	{#if t.entry}
		<MenuDivider />
		<MenuItem icon="trash-2" tone="danger" onselect={pick(() => inbox.remove(t.id))}>Delete thread</MenuItem>
	{/if}
</Menu>
