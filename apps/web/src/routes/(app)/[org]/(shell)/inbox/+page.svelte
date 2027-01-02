<script lang="ts">
	/*
	 * The org's Inbox (plan W31–W32, `inbox.html`, `inbox-phone.html`): the list of threads beside the open one. The
	 * view, the folder and the project are in the address (`?view=`, `?folder=`, `?project=` a project key) and the
	 * open thread too (`?t=`). Keys: J/K next and previous, E archive, R reply, U unread, M read, S snooze, X select,
	 * L link, O or Enter open, C new message, D done. On a phone the list shows first and a thread takes the screen.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Icon } from "@yard/shared/ui";
	import { writeText } from "@yard/shared/ui/dnd/clipboard.ts";
	import FoldersSheet from "#lib/inbox/FoldersSheet.svelte";
	import InboxList from "#lib/inbox/InboxList.svelte";
	import NewMessage from "#lib/inbox/NewMessage.svelte";
	import ThreadPane from "#lib/inbox/ThreadPane.svelte";
	import { InboxSystem, setInbox } from "#lib/inbox/inbox.svelte.ts";
	import { inboxKey, viewById } from "#lib/inbox/inbox-model.ts";
	import { getOpenPage } from "#lib/shell/panes/open-page.ts";
	import { getShellState, hueOf } from "#lib/shell/shell.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const shell = getShellState();
	const orgs = getOrgState();
	const openPage = getOpenPage();

	const inbox = setInbox(
		new InboxSystem({
			org: () => shell?.org ?? null,
			me: () => (auth.user ? { id: auth.user.id, name: auth.user.name || auth.user.email } : null),
			projects: () => (shell?.projects ?? []).map((p) => ({ id: p.id, key: p.key ?? null, name: p.name, hue: hueOf(p.colour) ?? 0 })),
			people: () => orgs.members.map((m) => ({ id: m.userId, name: m.name })),
			goto: (href) => void goto(href),
			notify: (text, tone, undo, open) => void toasts.show(text, tone, undo ? { label: "Undo", icon: "undo-2", run: undo } : open ? { label: open.label, icon: "message-square", run: open.run } : undefined),
		}),
	);

	// ui-state: the New message dialog and the phone's folders sheet
	let composing = $state(false);
	// ui-state: the phone's views and folders sheet is open
	let foldersOpen = $state(false);

	const org = $derived(page.params.org ?? "");
	const rulesHref = $derived(`/${org}/inbox/rules`);
	const phone = $derived(viewport.phone);
	const search = $derived(page.url.searchParams);
	const projectId = $derived(shell?.projects.find((p) => p.key === search.get("project"))?.id ?? null);

	// The address says what the list shows.
	$effect(() => {
		const view = viewById(search.get("view")).id;
		const folder = search.get("folder");
		const project = projectId;
		untrack(() => inbox.setFilters({ view, folder, project }));
	});

	$effect(() => {
		if (!shell?.org?.id || !auth.user?.id) return;
		return untrack(() => inbox.start());
	});

	// `?t=` opens a thread; opening one writes it back.
	$effect(() => {
		const t = search.get("t");
		untrack(() => {
			if (t !== inbox.currentId) void inbox.open(t);
		});
	});
	$effect(() => {
		const id = inbox.currentId;
		untrack(() => {
			if ((page.url.searchParams.get("t") ?? null) === id) return;
			const q = new URLSearchParams(page.url.search);
			if (id) q.set("t", id);
			else q.delete("t");
			const s = q.toString();
			void goto(`${page.url.pathname}${s ? `?${s}` : ""}`, { replaceState: true });
		});
	});

	function hrefOf(view: string, folder: string | null): string {
		const q = new URLSearchParams();
		if (view) q.set("view", view);
		if (folder) q.set("folder", folder);
		const p = search.get("project");
		if (p) q.set("project", p);
		const s = q.toString();
		return `/${org}/inbox${s ? `?${s}` : ""}`;
	}

	function copyLink(t: { id: string }) {
		void writeText(new URL(`/${org}/inbox?t=${t.id}`, location.origin).href).then(() => toasts.show("Link copied"));
	}

	const typing = (el: EventTarget | null) => {
		const node = el as HTMLElement | null;
		return !!node && (node.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName) || !!node.closest("[role=dialog], [role=menu], .p-popover"));
	};

	function keydown(event: KeyboardEvent) {
		if (event.defaultPrevented || typing(event.target)) return;
		if (event.key === "Escape" && inbox.selected.size) {
			inbox.clearSelection();
			return;
		}
		const key = inboxKey(event);
		if (!key) return;
		const t = inbox.current;
		event.preventDefault();
		switch (key) {
			case "next":
				return inbox.step(1);
			case "prev":
				return inbox.step(-1);
			case "open":
				if (!t) inbox.step(1);
				return;
			case "new":
				composing = true;
				return;
			case "select":
				if (t) inbox.toggle(t.id);
				return;
		}
		if (!t) return;
		if (key === "archive") void inbox.archive(t.id);
		else if (key === "read" || key === "unread") void inbox.mark(t.id, key);
		else if (key === "reply" || key === "replyAll") {
			inbox.replyMode = key === "replyAll" ? "all" : "reply";
			inbox.replying = t.source === "mail";
		}
		else if (key === "snooze") void inbox.snooze(t.id, inbox.snoozeChoices(t.id).find((c) => c.id === "tomorrow")!);
		else if (key === "done") void inbox.done(t.id);
		else if (key === "link") document.querySelector<HTMLElement>("[data-thread-pane] .p-linkbar-add")?.click();
	}
</script>

<svelte:window onkeydown={keydown} />
<svelte:head><title>Inbox · Yard</title></svelte:head>

<div class={["inbox", { open: !!inbox.currentId, phone }]} data-inbox>
	<div class="col">
		<InboxList {inbox} {rulesHref} {phone} onnew={() => (composing = true)} onfolders={() => (foldersOpen = true)} onfolder={(id) => void goto(hrefOf(viewById(search.get("view")).id, id))} onopentab={openPage && ((href) => openPage(href, "tab"))} oncopylink={copyLink} />
		{#if phone && !inbox.selected.size}
			<!-- Above the shell's Ask button, which sits over the tab bar's right end. -->
			<button type="button" class="p-fab compose" aria-label="New message" data-tip="New message" onclick={() => (composing = true)} data-inbox="new"><Icon name="square-pen" class="p-i" /></button>
		{/if}
	</div>
	<div class="read">
		<ThreadPane {inbox} {phone} />
	</div>
</div>

{#if composing}
	<NewMessage {inbox} {phone} onclose={() => (composing = false)} />
{/if}
{#if foldersOpen}
	<FoldersSheet {inbox} {hrefOf} {rulesHref} onclose={() => (foldersOpen = false)} />
{/if}

<style>
	.inbox {
		display: flex;
		height: 100%;
		min-height: 0;
		min-width: 0;
	}
	.col {
		position: relative;
		width: 448px;
		flex: none;
		min-height: 0;
		border-right: 1px solid var(--line);
		display: flex;
		flex-direction: column;
	}
	.read {
		flex: 1;
		min-width: 0;
		min-height: 0;
		display: flex;
	}
	@media (max-width: 1100px) {
		.col {
			width: 380px;
		}
	}
	.inbox.phone .col {
		width: 100%;
		border-right: 0;
	}
	.inbox.phone .read {
		display: none;
	}
	.compose {
		position: absolute;
		right: 16px;
		bottom: 72px;
		border: 0;
	}
	.inbox.phone.open .col {
		display: none;
	}
	.inbox.phone.open .read {
		display: flex;
	}
</style>
