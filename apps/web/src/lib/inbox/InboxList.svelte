<script lang="ts">
	import { BulkBar, Button, Checkbox, EmptyState, GroupHead, Icon, IconButton, InboxRow, Menu, MenuItem, Segmented, Spinner, TextField, type InboxRowAct } from "@yard/shared/ui";
	import type { InboxThread } from "@yard/shared/contract";
	import { badgeOf, dayGroups, fromOf, linkChip, openOffers, rowTime, SHOW_ITEMS, SOURCE_ICON, unread, viewById, type InboxShow } from "./inbox-model.ts";
	import type { InboxSystem } from "./inbox.svelte.ts";

	/**
	 * The Inbox's list column (`inbox.html`): the head (the view's name and count, All / Unread / From agents, Mark all
	 * read, Sources and rules, New message), the toolbar (select all, project, search, how many unread), the threads in
	 * day groups with their offers inline, and the bulk bar over a selection.
	 */
	interface Props {
		inbox: InboxSystem;
		rulesHref: string;
		/** On a phone: the folders sheet opens from the head. */
		phone?: boolean;
		onnew: () => void;
		onfolders?: () => void;
		/** A folder picked (the page puts it in the address). */
		onfolder?: (id: string | null) => void;
	}

	let { inbox, rulesHref, phone = false, onnew, onfolders, onfolder }: Props = $props();

	// ui-state: the anchor of the head's ⋯ menu while it is open
	let moreAt = $state<HTMLElement | null>(null);

	const view = $derived(viewById(inbox.filters.view));
	const folder = $derived(inbox.folders.find((f) => f.id === inbox.filters.folder) ?? null);
	const groups = $derived(dayGroups(inbox.threads, inbox.now));
	const projects = $derived(inbox.deps.projects());

	const AGENT_SOURCES = new Set(["agent", "proposal", "conflict"]);
	const PERSON_SOURCES = new Set(["mention", "comment", "review", "follow"]);

	function acts(t: InboxThread): InboxRowAct[] {
		const out: InboxRowAct[] = [];
		for (const o of openOffers(t).slice(0, 2)) {
			if (o.kind === "answer" && o.options?.length) for (const choice of o.options.slice(0, 3)) out.push({ id: `${o.id}\n${choice}`, label: choice });
			else if (o.kind === "approve_diff") out.push({ id: o.id, label: o.label || "Approve", icon: "check", primary: true });
			else if (o.kind === "retry") out.push({ id: o.id, label: o.label || "Retry", icon: "rotate-ccw" });
			else if (o.kind === "confirm_proposal") out.push({ id: o.id, label: o.label || "Confirm", icon: "check", primary: true });
			else out.push({ id: o.id, label: o.label, icon: "external-link" });
		}
		return out;
	}

	function act(t: InboxThread, id: string) {
		const [offerId, answer] = id.split("\n");
		const offer = t.offers.find((o) => o.id === offerId);
		if (offer) void inbox.take(t.id, offer, answer);
	}

	const BULK = [
		{ id: "read", label: "Mark read", icon: "mail-open" as const },
		{ id: "archive", label: "Archive", icon: "archive" as const },
		{ id: "snooze", label: "Snooze", icon: "alarm-clock" as const },
		{ id: "done", label: "Done", icon: "circle-check" as const },
		{ id: "delete", label: "Delete", icon: "trash-2" as const, danger: true },
	];
</script>

<section class="list" aria-label="Threads" data-inbox-list>
	<header class="p-main-head">
		{#if phone && onfolders}
			<IconButton label="Views and folders" onclick={onfolders} data-inbox="folders"><Icon name="folder" class="p-i" /></IconButton>
		{/if}
		<h1 class="p-h3">{folder?.name ?? view.label}</h1>
		{#if inbox.unread}<span class="p-c3 p-sm" data-unread-count>{inbox.unread} unread</span>{/if}
		<span class="p-ml-auto"></span>
		{#if !phone}
			<Segmented size="sm" items={SHOW_ITEMS} value={inbox.filters.show} onchange={(v) => inbox.setShow(v as InboxShow)} label="Show" />
		{/if}
		<Button size="sm" icon="square-pen" onclick={onnew} data-inbox="new">{phone ? "New" : "New message"}</Button>
		<IconButton label="More" haspopup="menu" expanded={!!moreAt} onclick={(e) => (moreAt = e.currentTarget as HTMLElement)}><Icon name="ellipsis" class="p-i" /></IconButton>
	</header>
	{#if phone}
		<div class="phone-seg"><Segmented size="sm" items={SHOW_ITEMS} value={inbox.filters.show} onchange={(v) => inbox.setShow(v as InboxShow)} label="Show" /></div>
	{/if}
	<div class="p-toolbar plain sm tools">
		<Checkbox checked={inbox.allSelected} mixed={inbox.selected.size > 0 && !inbox.allSelected} label="Select all" onchange={(on) => inbox.selectAll(on)} />
		<select class="p-select ghost sm" aria-label="Project" value={inbox.filters.project ?? ""} onchange={(e) => inbox.setFilters({ project: e.currentTarget.value || null })}>
			<option value="">All projects</option>
			{#each projects as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
		</select>
		{#if inbox.folders.length && !phone}
			<select class="p-select ghost sm" aria-label="Folder" value={inbox.filters.folder ?? ""} onchange={(e) => onfolder?.(e.currentTarget.value || null)} data-inbox="folder">
				<option value="">Every folder</option>
				{#each inbox.folders as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
			</select>
		{/if}
		<TextField size="sm" icon="search" value={inbox.filters.search} placeholder="Search" ariaLabel="Search the inbox" oninput={(v) => inbox.setFilters({ search: v })} class="search" />
	</div>

	<div class="rows">
		{#if inbox.error && !inbox.threads.length}
			<EmptyState title="Could not load the inbox" icon="circle-alert">{inbox.error}</EmptyState>
		{:else if inbox.loading && !inbox.loaded}
			<div class="wait"><Spinner size={16} /></div>
		{:else if !inbox.threads.length}
			<EmptyState title={inbox.filters.search ? "Nothing matches" : "All caught up"} icon="inbox">
				{inbox.filters.search ? "No thread has that." : "Questions, reviews, mail and failures land here."}
			</EmptyState>
		{/if}
		<!-- The listbox holds only the day heads (presentation) and the options; the states and Show more sit outside it. -->
		{#if groups.length}<div role="listbox" aria-label="Threads" aria-multiselectable="true">
		{#each groups as g (g.label)}
			<GroupHead label={g.label} count={g.threads.length} />
			{#each g.threads as t (t.id)}
				{@const project = inbox.projectOf(t.projectId)}
				<InboxRow
					id={t.id}
					from={fromOf(t)}
					kind={AGENT_SOURCES.has(t.source) ? "agent" : PERSON_SOURCES.has(t.source) ? "person" : "source"}
					icon={SOURCE_ICON[t.source]}
					tone={t.source === "ci" && openOffers(t).some((o) => o.kind === "retry") ? "danger" : "neutral"}
					badge={badgeOf(t)}
					project={project ? { key: project.key ?? project.name.slice(0, 3).toUpperCase(), name: project.name, hue: project.hue } : null}
					time={rowTime(t.lastActivityAt, inbox.now)}
					subject={t.subject}
					preview={t.preview}
					chips={t.links.slice(0, 2).map((l) => {
						const c = linkChip(l);
						return { type: c.type, title: c.label };
					})}
					acts={acts(t)}
					unread={unread(t)}
					selected={inbox.currentId === t.id}
					checked={inbox.selected.has(t.id)}
					onopen={() => void inbox.open(t.id)}
					oncheck={() => inbox.toggle(t.id)}
					onact={(id) => act(t, id)}
				/>
			{/each}
		{/each}
		</div>{/if}
		{#if inbox.nextCursor}
			<div class="more"><Button size="sm" variant="ghost" loading={inbox.loading} onclick={() => void inbox.more()}>Show more</Button></div>
		{/if}
	</div>

	{#if inbox.selected.size}
		<BulkBar count={inbox.selected.size} actions={BULK} onaction={(id) => void inbox.bulkAction(id as "read")} onclear={() => inbox.clearSelection()} />
	{/if}
</section>

{#if moreAt}
	<Menu anchor={moreAt} placement="bottom-end" label="Inbox" onclose={() => (moreAt = null)}>
		<MenuItem icon="check-check" onselect={() => ((moreAt = null), void inbox.markAllRead())}>Mark all read</MenuItem>
		<MenuItem icon="settings-2" onselect={() => ((moreAt = null), inbox.deps.goto(rulesHref))}>Sources and rules</MenuItem>
	</Menu>
{/if}

<style>
	.list {
		position: relative;
		display: flex;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
		height: 100%;
	}

	.tools {
		gap: 6px;
		padding: 0 12px;
	}
	.tools :global(.search) {
		flex: 1;
		min-width: 80px;
	}
	.phone-seg {
		padding: 0 12px 8px;
	}
	.rows {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding-bottom: 64px;
	}
	.wait,
	.more {
		display: flex;
		justify-content: center;
		padding: var(--s4);
	}
</style>
