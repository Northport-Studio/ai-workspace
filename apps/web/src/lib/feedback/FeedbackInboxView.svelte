<script lang="ts">
	/*
	 * The Feedback page's body (O37, on Pane): the source tabs, the state filter, the entries with their Make and More
	 * menus, the selection bar, and the Settings, Hosted form and API dialogs. Stateless: the page
	 * (`routes/(app)/[org]/[scope]/feedback`) makes the inbox and answers what needs the project (an item's address,
	 * making something), so the catalog can draw it from fixtures.
	 */
	import { tick } from "svelte";
	import { feedbackHeadline, feedbackRunnerLine } from "@yard/shared";
	import { Banner, Button, Checkbox, DialogBody, DialogFooter, DialogHeader, Dot, EmptyState, Icon, IconButton, Menu, MenuDivider, MenuItem, Modal, RemovedRow, Segmented, Select, SelectionBar, Spinner, Status, Tag, TextArea, TextField, Toggle, collapse, contextMenuAt, flip, type MenuPoint, type StatusTone } from "@yard/shared/ui";

	import { relativeTime } from "#lib/workspace/time.ts";
	import type { FeedbackEntry, FeedbackInbox, FeedbackStateFilter } from "./inbox.svelte.ts";

	type Made = FeedbackEntry["made"][number];

	interface Props {
		inbox: FeedbackInbox;
		/** `/:org/:KEY`: the items and prototypes made from entries link under it. */
		base: string;
		/** The org's slug, for Open API keys. */
		org: string;
		/** A project's page, by its slug. */
		containerHref: (slug: string) => string;
		/** A project made from an entry, as the sidebar says it, while it is open; null when it is not. */
		projectState?: (made: Made) => { label: string; tone: StatusTone } | null;
		/** The entry `?entry=` landed on: it is marked. */
		landed?: string | null;
		/** Prototype or Write spec: the agent is asked, with the entries' requests. */
		onmake: (entries: FeedbackEntry[], mode: "work" | "prototype", specFirst: boolean, from?: HTMLElement | null) => void;
		/** New item: opens a draft per entry (`inbox.itemDrafts`), to change before the items are made. */
		onmakeitems: (entries: FeedbackEntry[]) => void;
	}

	let { inbox, base, org, containerHref, projectState = () => null, landed = null, onmake, onmakeitems }: Props = $props();

	/** The contract's `other` is general feedback, the first kind the Send feedback dialog offers. */
	const KIND = { feature: "Idea", bug: "Problem", other: "Feedback" } as const;
	const STATUS = { new: { label: "New", tone: "info" }, seen: { label: "Seen", tone: "neutral" }, in_progress: { label: "In progress", tone: "info" }, done: { label: "Done", tone: "ok" } } as const;
	const SOURCE = { form: "Form", api: "API", yard: "Yard app", project: "Follow-up" } as const;
	const EMAIL = [
		{ value: "optional", label: "Ask, but allow sending without" },
		{ value: "required", label: "Require it" },
		{ value: "off", label: "Do not ask" },
	];
	const views = $derived([
		{ value: "inbox", label: "Inbox" },
		{ value: "archived", label: inbox.counts.archived ? `Archived ${inbox.counts.archived}` : "Archived" },
	]);
	/** The summary of the list's states, each one a filter: "All 6", "New 3", "Seen 2", "In progress 0", "Done 1". */
	const states = $derived((["all", "new", "seen", "in_progress", "done"] as const).map((value) => ({ value, label: `${value === "all" ? "All" : STATUS[value].label} ${inbox.stateCounts[value]}` })));
	/** Where the entries come from, the page's tabs: "Feedback 4", "Follow-ups 2", "All 6". */
	const sources = $derived(([["feedback", "Feedback"], ["follow-ups", "Follow-ups"], ["all", "All"]] as const).map(([value, label]) => ({ value, label, count: inbox.sourceCounts[value] })));
	const shown = $derived(inbox.shown ?? []);
	/** What the list shows when the filters hide every entry: "No new follow-ups". */
	const hiddenTitle = $derived(`No ${inbox.state === "all" ? "" : `${STATUS[inbox.state].label.toLowerCase()} `}${inbox.source === "follow-ups" ? "follow-ups" : inbox.source === "feedback" ? "feedback" : "entries"}`);
	const form = $derived(inbox.form);
	const draft = $derived(inbox.draft);
	const picked = $derived(inbox.selected);

	/** Who marked it seen, in progress or done, and when: a person, or the project made from it (started, then merged). */
	function statusBy(e: FeedbackEntry): string | null {
		const by = e.statusBy;
		if (!by || e.status === "new") return null;
		const when = e.statusAt ? `, ${relativeTime(e.statusAt)}` : "";
		if (by.project && e.status === "done") return `Done when ${by.project.title} was merged${when}`;
		if (by.project) return `${STATUS[e.status].label} since ${by.name} started ${by.project.title}${when}`;
		return `${STATUS[e.status].label} by ${by.name}${when}`;
	}
	/** Done: it is dealt with, so nothing more is made from it (Prototype, Write spec and Start work are hidden). */
	const makes = (entries: FeedbackEntry[]) => entries.some((e) => e.status !== "done");
	const sender = (e: FeedbackEntry) => (e.name && e.email ? `${e.name} <${e.email}>` : (e.name ?? e.email ?? "no name given"));
	/**
	 * The muted line under an entry's title: "Form · Feedback · Maja Lind <maja@…> · 12 min ago · from /exports". A
	 * follow-up names no kind: its source says Follow-up, and the project it came from follows the line.
	 */
	const meta = (e: FeedbackEntry) =>
		[SOURCE[e.source], e.source === "project" ? "" : KIND[e.kind], sender(e), relativeTime(e.createdAt), e.page ? `from ${e.page}` : "", e.archivedAt ? `archived ${relativeTime(e.archivedAt)}` : ""].filter(Boolean).join(" · ");
	/** "3 new", "6 entries", "2 of 3 selected": the header of the list, next to Select all. */
	const listed = $derived(
		inbox.selected.length ? `${inbox.selected.length} of ${shown.length} selected` : inbox.state === "all" ? `${shown.length} ${shown.length === 1 ? "entry" : "entries"}` : `${shown.length} ${STATUS[inbox.state].label.toLowerCase()}`,
	);
	const madeLabel = (m: Made) => (m.kind === "project" ? `Project: ${m.title}` : m.kind === "task" ? `Item${m.ref ? ` ${m.ref}` : ""}: ${m.title}` : "Prototype");

	/** An entry's Make menu (Prototype, Write spec, Start work) or its More menu (the other marks, Archive, Delete), with the button it hangs off. */
	let menu = $state<{ kind: "make" | "more"; entry: FeedbackEntry; anchor: HTMLElement; point?: MenuPoint } | null>(null); // ui-state: the open row menu
	const openMenu = (kind: "make" | "more", entry: FeedbackEntry, event: MouseEvent) => (menu = menu?.kind === kind && menu.entry.id === entry.id ? null : { kind, entry, anchor: event.currentTarget as HTMLElement });
	/** A right-click on an entry opens its More menu at the pointer. */
	function menuAt(entry: FeedbackEntry, event: MouseEvent) {
		if (!inbox.canEdit || (event.target as Element).closest("a, input, textarea")) return;
		const at = contextMenuAt(event);
		if (!at) return;
		const row = event.currentTarget as HTMLElement;
		menu = { kind: "more", entry, anchor: row.querySelector<HTMLElement>("[data-feedback-more] button") ?? row, point: at.point };
	}

	/** Rows animate only for a removal: a filter or a reload changes the list at once. */
	const motion = $derived(inbox.moving ? undefined : { duration: 0 });
	/**
	 * A removed row leaves while the focus is in it (Undo was pressed, or its time ran out): the focus goes to the entry
	 * back in its place, else to the next entry's More button (the one before at the end), else to the list's header.
	 */
	async function focusAfter(row: HTMLElement, key: string) {
		const li = row.closest("li");
		const near = (from: Element | null | undefined, step: "nextElementSibling" | "previousElementSibling") => {
			for (let at = from; at; at = at[step]) if (at.matches("[data-feedback-entry-id]")) return at.getAttribute("data-feedback-entry-id");
			return null;
		};
		const next = near(li?.nextElementSibling, "nextElementSibling") ?? near(li?.previousElementSibling, "previousElementSibling");
		await tick();
		const more = (id: string | null) => (id ? document.querySelector<HTMLElement>(`[data-feedback-entry-id="${CSS.escape(id)}"] [data-feedback-more] button`) : null);
		(more(key) ?? more(next) ?? document.querySelector<HTMLElement>("[data-feedback-select-all] input, [data-feedback-entries]"))?.focus();
	}

	/** Feedback settings: where feedback comes from (the hosted form, the API). The form's and the API's dialogs open over it. */
	let settingsOpen = $state(false); // ui-state: the Settings dialog is open
	let apiOpen = $state(false); // ui-state: the API dialog is open
	const example = $derived(`curl -X POST ${inbox.apiUrl} \\
  -H "Authorization: Bearer $YARD_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"kind":"bug","title":"Export fails over 10 MB","body":"Steps to reproduce","email":"sam@example.com","page":"/exports"}'`);
	const formExample = $derived(form ? `curl -X POST ${form.submitUrl} \\
  -H "Content-Type: application/json" \\
  -d '{"kind":"feature","title":"Dark mode"}'` : "");
	/** Connect an app: what to tell an agent in a project on the app's repository, and the one variable the app needs. */
	const CONNECT_ASK = "Connect Yard feedback with this app";
	const connectVariable = $derived(form ? `YARD_FEEDBACK_URL=${form.submitUrl}` : "");
</script>

<div class="fb" data-view="feedback" data-feedback-loaded={inbox.entries !== null} data-feedback-count={inbox.entries?.length ?? 0}>
	<div class="p-main-head">
		<h1 class="p-main-title fb-h1"><Icon name="megaphone" size="md" />Feedback</h1>
		<div class="p-main-actions">
			{#if form}<span data-feedback-form-state={form.published ? "published" : "draft"}><Status label={form.published ? "Form published" : "Form draft"} tone={form.published ? "ok" : "neutral"} variant="plain" /></span>{/if}
			<span data-feedback-settings><Button size="sm" icon="settings" onclick={() => (settingsOpen = true)}>Settings</Button></span>
		</div>
	</div>

	<!-- Which kind of entry the list shows is the main choice: the page's tabs, with the inbox or its archive at their end. -->
	<div class="p-tabs fb-tabs">
	<div role="tablist" aria-label="Filter by source" class="fb-sourcetabs" data-feedback-sources-filter={inbox.source}>
		{#each sources as tab (tab.value)}
			<button type="button" role="tab" class="p-tab" aria-selected={tab.value === inbox.source} onclick={() => inbox.filterSource(tab.value)} data-feedback-source-tab={tab.value}>
				{tab.label}{#if inbox.entries}<span class="p-count">{tab.count}</span>{/if}
			</button>
		{/each}
	</div>
		<span class="fb-views"><Segmented label="Feedback lists" size="sm" items={views} value={inbox.view} onchange={(v) => inbox.show(v as "inbox" | "archived")} /></span>
	</div>

	<div class="p-main-body" data-scroll>
		<section class="p-pg fb-col" aria-label="Entries">
			{#if inbox.entries?.length}
				<div class={["fb-head", inbox.canEdit && "can-edit"]} data-feedback-select-all={inbox.canEdit || undefined}>
					{#if inbox.canEdit}<Checkbox checked={inbox.allSelected} label={inbox.allSelected ? "Select none" : "Select all"} disabled={!shown.length} onchange={(on) => inbox.selectAll(on)} />{/if}
					<span class="p-c2 p-sm" aria-live="polite">{listed}</span>
					<span class="fb-states" data-feedback-states={inbox.state}><Segmented label="Filter by state" size="sm" items={states} value={inbox.state} onchange={(v) => inbox.filter(v as FeedbackStateFilter)} /></span>
				</div>
			{/if}

			{#if inbox.error}
				<Banner tone="red">
					The feedback could not be read: {inbox.error}
					{#snippet action()}<Button size="sm" onclick={() => void inbox.load()}>Try again</Button>{/snippet}
				</Banner>
			{:else if !inbox.entries}
				<div class="p-hstack p-c2"><Spinner />Reading the feedback</div>
			{:else if inbox.entries.length === 0 && inbox.removed.length === 0}
				{#if inbox.view === "archived"}
					<EmptyState title="Nothing archived" icon="archive" size="sm">Entries you archive from the inbox show up here.</EmptyState>
				{:else}
					<EmptyState title="No feedback yet" icon="inbox" size="sm">
						{form?.published ? "Share the form's link, or send entries through the API. They show up here." : "Publish the form under Settings and share its link, or send entries through the API. They show up here."}
					</EmptyState>
				{/if}
			{:else if inbox.rows.length === 0}
				<EmptyState title={hiddenTitle} icon="filter" size="sm">
					{#if inbox.state === "all"}None of the {inbox.view === "archived" ? "archived entries" : "entries in the inbox"} is {inbox.source === "follow-ups" ? "a follow-up of a closed project" : "feedback people sent"}.{:else}None of the {inbox.view === "archived" ? "archived entries" : "entries in the inbox"} {inbox.source === "all" ? "" : inbox.source === "follow-ups" ? "that are follow-ups " : "that people sent "}is marked {STATUS[inbox.state].label.toLowerCase()}.{/if}
					{#snippet action()}<Button size="sm" onclick={() => { inbox.filterSource("all"); inbox.filter("all"); }}>Show all</Button>{/snippet}
				</EmptyState>
			{:else}
				<div class="p-card">
					<ul class="p-list fb-list" tabindex="-1" data-feedback-entries={inbox.view}>
						<!-- An entry that leaves collapses in place and the rows below slide up; a deleted, archived or marked one leaves a removed row with Undo where it was. -->
						{#each inbox.rows as row (row.key)}
							{@const e = row.kind === "entry" ? row.entry : null}
							{@const gone = row.kind === "removed" ? row.removed : null}
							<li
								animate:flip={motion}
								out:collapse={motion}
								class={gone ? "fb-gone" : ["fb-entry", inbox.canEdit && "can-edit", e && landed === e.id && "is-landed", e && inbox.selection.has(e.id) && "is-selected"]}
								data-feedback-removed={gone?.key}
								data-feedback-entry={e?.status}
								data-feedback-source={e?.source}
								data-feedback-entry-id={e?.id}
								data-feedback-landed={(e && landed === e.id) || undefined}
								data-feedback-selected={(e && inbox.selection.has(e.id)) || undefined}
								oncontextmenu={(event) => e && menuAt(e, event)}
							>
								{#if gone}
									<RemovedRow
										text={gone.text}
										icon={gone.icon}
										ms={inbox.undoMs}
										keys={inbox.undoKeys.keys}
										ariaKeys={inbox.undoKeys.ariaKeys}
										focus={inbox.focusRemoved === gone.id}
										onundo={() => inbox.undoRemoved(gone.id)}
										onhold={(by, held) => inbox.holdRemoved(gone.id, by, held)}
										onleave={(el) => void focusAfter(el, gone.key)}
									/>
								{:else if e}
									{#if inbox.canEdit}<span class="fb-check"><Checkbox checked={inbox.selection.has(e.id)} label={`Select "${feedbackHeadline(e)}"`} onchange={(on) => inbox.toggle(e.id, on)} /></span>{/if}
									<div class="fb-main">
										<!-- The title first, with its state beside it: a dot while it is new, the state's chip after that. -->
										<div class="fb-title-line">
											{#if e.status === "new"}<Dot tone="info" label="New" data-tip="New" />{/if}
											<span class="fb-title">{feedbackHeadline(e)}</span>
											{#if e.status !== "new"}<Status label={STATUS[e.status].label} tone={STATUS[e.status].tone} />{/if}
											{#if e.context?.area === "environment"}<Tag>Environment</Tag>{/if}
											{#if e.context?.by === "agent"}<Tag>Sent by an agent</Tag>{/if}
										</div>
										<span class="p-c3 p-sm fb-wrap" data-feedback-meta>
											{meta(e)}{#if e.from}{" · "}<span data-feedback-from={e.from.removed ? "removed" : "project"}>{#if !e.from.removed && e.from.slug}from <a class="p-link" href={containerHref(e.from.slug)}>{e.from.title}</a>{:else}from {e.from.title} (removed){/if}</span>{/if}
										</span>
										{#if statusBy(e)}<span class="p-c3 p-sm" data-feedback-status-by={e.statusBy?.project ? "project" : "person"}>{statusBy(e)}</span>{/if}
										{#if e.body}<p class="p-c2 fb-body fb-wrap" title={e.body}>{e.body}</p>{/if}
										{#if e.context?.appVersion || e.context?.viewport}
											<span class="p-c3 p-sm">{[e.context?.appVersion ? `App ${e.context.appVersion}` : "", e.context?.viewport ? `${e.context.viewport.w}×${e.context.viewport.h}` : ""].filter(Boolean).join(", ")}</span>
										{/if}
										{#if e.context?.runner}<span class="p-mono p-c3">{feedbackRunnerLine(e.context.runner)}</span>{/if}
										{#if e.made.length > 0}
											<ul class="fb-made p-sm" aria-label="Made from this entry" data-feedback-made={e.made.length}>
												{#each e.made as m (m.kind + m.id)}
													<li class="fb-wrap" data-feedback-made-kind={m.kind} data-feedback-made-removed={m.removed || undefined}>
														{#if m.removed}
															<span class="p-c3">{madeLabel(m)} (removed)</span>
														{:else if m.kind === "task"}
															<a class="p-link" href={`${base}/items`} title={m.title}>{madeLabel(m)}</a>
														{:else if m.kind === "project" && m.slug}
															{@const state = projectState(m)}
															<a class="p-link" href={containerHref(m.slug)}>{madeLabel(m)}</a>
															{#if state}<span class="fb-made-state" data-feedback-made-state={state.label}><Status label={state.label} tone={state.tone} variant="plain" /></span>{/if}
														{:else}
															<a class="p-link" href={`${base}/prototypes/${m.id}`} title={m.title}>{madeLabel(m)}</a>
														{/if}
														<span class="p-c3">{m.by ? `by ${m.by.name}, ` : ""}{relativeTime(m.at)}</span>
													</li>
												{/each}
											</ul>
										{/if}
									</div>
									{#if inbox.canEdit}
										<!-- Make (hidden once it is done), Mark done, and the rest under More. On a phone they go under the text. -->
										<div class="fb-actions" data-feedback-actions>
											{#if makes([e])}<span data-feedback-make><Button size="sm" haspopup="menu" expanded={menu?.kind === "make" && menu.entry.id === e.id} onclick={(event) => openMenu("make", e, event)}>Make<Icon name="chevron-down" size="sm" /></Button></span>{/if}
											{#if e.status !== "done"}<IconButton label="Mark done" disabled={inbox.busy !== null} onclick={() => void inbox.setStatus(e.id, "done")}><Icon name="check" size="md" /></IconButton>{/if}
											<span class="fb-more" data-feedback-more><IconButton label="More" active={menu?.kind === "more" && menu.entry.id === e.id} onclick={(event) => openMenu("more", e, event)}><Icon name="ellipsis" size="md" /></IconButton></span>
										</div>
									{/if}
								{/if}
							</li>
						{/each}
					</ul>
				</div>
				{#if inbox.canEdit && picked.length > 0}
					<!-- One project or prototype from all the selected entries, or the same mark for all of them. It stays in view while the list scrolls under it. -->
					<SelectionBar
						variant="row"
						label="Selected entries"
						count={picked.length}
						text={picked.length === 1 ? "1 entry selected" : `${picked.length} entries selected`}
						data={{ "data-feedback-selection-bar": String(picked.length) }}
						actions={[
							...(makes(picked)
								? [
										{ id: "prototype", label: "Prototype", group: "make" },
										{ id: "spec", label: "Write spec", group: "make" },
										{ id: "work", label: picked.length === 1 ? "New item…" : "Item each…", group: "make", disabled: inbox.busy !== null },
									]
								: []),
							...(["new", "seen", "done"] as const).map((status) => ({ id: `mark:${status}`, label: `Mark ${status}`, tone: "ghost" as const, group: "mark", disabled: inbox.busy !== null || picked.every((e) => e.status === status) })),
							{ id: "archive", label: inbox.view === "inbox" ? "Archive" : "Restore", tone: "ghost", group: "mark", disabled: inbox.busy !== null },
						]}
						onaction={(id) => {
							if (id === "prototype") onmake(picked, "prototype", false);
							else if (id === "spec") onmake(picked, "work", true);
							else if (id === "work") onmakeitems(picked);
							else if (id === "archive") void inbox.archiveSelected(inbox.view === "inbox");
							else if (id.startsWith("mark:")) void inbox.markSelected(id.slice(5) as "new" | "seen" | "done");
						}}
						onclear={() => inbox.clearSelection()}
					/>
				{/if}
			{/if}
		</section>
	</div>
</div>


{#if menu?.kind === "make"}
	{@const entry = menu.entry}
	{@const anchor = menu.anchor}
	<Menu anchor={menu.anchor} placement="bottom-end" width={200} label={`Make from "${feedbackHeadline(entry)}"`} onclose={() => (menu = null)}>
		<MenuItem onselect={() => onmake([entry], "prototype", false, anchor)}>{#snippet leading()}<Icon name="square-dashed" size="sm" class="p-c3" />{/snippet}Prototype</MenuItem>
		<MenuItem onselect={() => onmake([entry], "work", true, anchor)}>{#snippet leading()}<Icon name="file" size="sm" class="p-c3" />{/snippet}Write spec</MenuItem>
		<MenuItem disabled={inbox.busy !== null} onselect={() => onmakeitems([entry])}>{#snippet leading()}<Icon name="square-check" size="sm" class="p-c3" />{/snippet}New item…</MenuItem>
	</Menu>
{:else if menu?.kind === "more"}
	{@const entry = menu.entry}
	<Menu anchor={menu.anchor} point={menu.point} placement="bottom-end" width={200} label={`More for "${feedbackHeadline(entry)}"`} onclose={() => (menu = null)}>
		{#if entry.status !== "seen"}<MenuItem disabled={inbox.busy !== null} onselect={() => void inbox.setStatus(entry.id, "seen")}>{#snippet leading()}<Icon name="eye" size="sm" class="p-c3" />{/snippet}Mark seen</MenuItem>{/if}
		{#if entry.status !== "new"}<MenuItem disabled={inbox.busy !== null} onselect={() => void inbox.setStatus(entry.id, "new")}>{#snippet leading()}<Icon name="circle" size="sm" class="p-c3" />{/snippet}Mark new</MenuItem>{/if}
		<MenuItem disabled={inbox.busy !== null} onselect={() => void inbox.setArchived(entry.id, !entry.archivedAt)}>{#snippet leading()}<Icon name="archive" size="sm" class="p-c3" />{/snippet}{entry.archivedAt ? "Restore" : "Archive"}</MenuItem>
		<MenuDivider />
		<MenuItem tone="danger" onselect={() => inbox.remove(entry.id)}>{#snippet leading()}<Icon name="trash-2" size="sm" />{/snippet}Delete</MenuItem>
	</Menu>
{/if}

{#if inbox.itemDrafts?.length}
	{@const drafts = inbox.itemDrafts}
	<!-- Nothing is made before the button: the title and the prompt are the person's to change. -->
	<Modal width={760} label="New item from feedback" sheet onclose={() => inbox.closeItems()} data-feedback-dialog="items">
		<DialogHeader title={drafts.length === 1 ? "New item from feedback" : `${drafts.length} new items from feedback`} description="Change the title and the prompt as you like: the agent that works on it reads the prompt." />
		<DialogBody>
			{#each drafts as draft, i (draft.entryId)}
				<div class="fb-draft" data-feedback-item-draft={draft.entryId}>
					<TextField label={drafts.length === 1 ? "Title" : `Title ${i + 1}`} value={draft.title} autofocus={i === 0} oninput={(v) => (draft.title = v)} />
					<TextArea label="Prompt" rows={drafts.length === 1 ? 14 : 7} value={draft.body} oninput={(v) => (draft.body = v)} />
				</div>
			{/each}
		</DialogBody>
		<DialogFooter>
			<Button onclick={() => inbox.closeItems()}>Cancel</Button>
			<span data-feedback-items-create><Button variant="primary" loading={inbox.busy === "items"} disabled={drafts.some((d) => !d.title.trim())} onclick={() => void inbox.makeItems()}>{drafts.length === 1 ? "Create item" : `Create ${drafts.length} items`}</Button></span>
		</DialogFooter>
	</Modal>
{/if}

{#if settingsOpen}
	<Modal width={560} label="Feedback settings" sheet onclose={() => (settingsOpen = false)} data-feedback-dialog="settings">
		<DialogHeader title="Feedback settings" description="Where feedback comes from." />
		<DialogBody>
			{#if !inbox.settingsLoaded}
				<div class="p-hstack p-c2"><Spinner />Reading the setup</div>
			{:else}
				<div class="fb-sources" data-feedback-sources>
					<div class="fb-source" data-feedback-source-row="form">
						<div class="fb-source-main">
							<span class="fb-strong">Hosted form</span>
							{#if form?.published}
								<a href={form.publicUrl} target="_blank" rel="noopener noreferrer" class="p-link p-mono fb-wrap">{form.publicUrl}</a>
							{:else if form}
								<span class="p-c3 p-sm">A draft: nobody can open it until you publish it.</span>
							{:else}
								<span class="p-c3 p-sm">A page with a link of its own, where anyone can send an idea or a problem without an account.</span>
							{/if}
						</div>
						<Status label={form?.published ? "Published" : form ? "Draft" : "Not set up"} tone={form?.published ? "ok" : "neutral"} variant="plain" />
						{#if form?.published}<IconButton label="Copy link" onclick={() => void inbox.copy(form.publicUrl, "the form's link")}><Icon name="copy" size="md" /></IconButton>{/if}
						{#if inbox.canEdit}<span data-feedback-edit-form><Button variant={form ? "secondary" : "primary"} size="sm" onclick={() => inbox.editForm()}>{form ? "Edit form" : "Set up form"}</Button></span>{/if}
					</div>
					<div class="fb-source" data-feedback-source-row="api">
						<div class="fb-source-main">
							<span class="fb-strong">API</span>
							<span class="p-c3 p-sm">Send entries from your own product or support tool, with an API key.</span>
						</div>
						<Button size="sm" onclick={() => (apiOpen = true)}>Show request</Button>
					</div>
					<div class="fb-source is-stacked" data-feedback-source-row="app">
						<div class="fb-source-main">
							<span class="fb-strong">Connect an app</span>
							<span class="p-c3 p-sm">In a project on your app's repository, tell its agent this. It adds a feedback button and dialog in your app's own design that send here.</span>
						</div>
						<div class="p-hstack">
							<code class="p-mono fb-code" data-feedback-connect-ask>{CONNECT_ASK}</code>
							<IconButton label="Copy what to tell the agent" onclick={() => void inbox.copy(CONNECT_ASK, "what to tell the agent")}><Icon name="copy" size="md" /></IconButton>
						</div>
						{#if form}
							<span class="p-c3 p-sm">Then set this variable for the app's server{form.published ? "" : ". The form is a draft: publish it, or the app's entries are refused"}.</span>
							<div class="p-hstack">
								<code class="p-mono fb-code" data-feedback-connect-variable>{connectVariable}</code>
								<IconButton label="Copy the variable" onclick={() => void inbox.copy(connectVariable, "the variable")}><Icon name="copy" size="md" /></IconButton>
							</div>
						{:else}
							<span class="p-c3 p-sm">The app sends to the hosted form's address: set up the form first, then set YARD_FEEDBACK_URL for the app's server.</span>
						{/if}
					</div>
				</div>
			{/if}
		</DialogBody>
		<DialogFooter><Button onclick={() => (settingsOpen = false)}>Close</Button></DialogFooter>
	</Modal>
{/if}

{#if draft}
	<Modal width={520} label="Hosted form" sheet onclose={() => inbox.closeForm()} data-feedback-dialog="form">
		<DialogHeader title="Hosted form" description="Anyone with the link can send feedback. It asks what it is about, for a title and for details." />
		<DialogBody>
			<TextField label="Title" value={draft.title} autofocus oninput={(v) => (draft.title = v)} />
			<TextArea label="Description" rows={2} value={draft.description} placeholder="Shown under the title. Say what you want to hear about." oninput={(v) => (draft.description = v)} />
			<TextField label="Address" mono prefix="/feedback/" value={draft.slug} placeholder={form ? form.slug : "made from the workspace's name"} hint="Lowercase letters, digits and dashes." oninput={(v) => (draft.slug = v)} />
			<Select label="Email address" full value={draft.email} options={EMAIL} onchange={(v) => (draft.email = v as typeof draft.email)} />
			<label class="p-hstack fb-publish">
				<Toggle label="Published" checked={draft.published} onchange={(on) => (draft.published = on)} />
				<span>Published <span class="p-c3">{draft.published ? "(anyone with the link can send)" : "(a draft only you see)"}</span></span>
			</label>
			{#if inbox.draftError}<p class="p-sm fb-error" role="alert">{inbox.draftError}</p>{/if}
		</DialogBody>
		<DialogFooter>
			<Button onclick={() => inbox.closeForm()}>Cancel</Button>
			<Button variant="primary" loading={inbox.busy === "form"} disabled={!draft.title.trim()} onclick={() => void inbox.saveForm()}>Save form</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if apiOpen}
	<Modal width={640} label="Send feedback through the API" sheet onclose={() => (apiOpen = false)} data-feedback-dialog="api">
		<DialogHeader title="Send feedback through the API" description="Entries sent this way show up in the inbox, labelled API." />
		<DialogBody>
			<div class="p-vstack">
				<p class="fb-p">With an API key that has the write scope. Give a title, details or both; kind is feature, bug or other.</p>
				<pre class="p-codeblock p-mono fb-pre">{example}</pre>
				<div class="p-hstack fb-wrap-row">
					<Button size="sm" onclick={() => void inbox.copy(example, "the request")}>Copy request</Button>
					<Button variant="ghost" size="sm" href="/{org}/settings/api-keys">Open API keys</Button>
					<Button variant="ghost" size="sm" href="/docs/api">Read the API reference</Button>
				</div>
			</div>
			{#if form?.published}
				<div class="p-vstack">
					<p class="fb-p">Without a key, to the published form's address. Send it from a server: a browser on another site is refused.</p>
					<pre class="p-codeblock p-mono fb-pre">{formExample}</pre>
					<div><Button size="sm" onclick={() => void inbox.copy(formExample, "the request")}>Copy request</Button></div>
				</div>
			{/if}
		</DialogBody>
		<DialogFooter><Button onclick={() => (apiOpen = false)}>Close</Button></DialogFooter>
	</Modal>
{/if}

<style>
	.fb {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
		background: var(--bg);
		color: var(--text);
	}
	.fb-h1 {
		flex: none;
		margin: 0;
	}
	/* On a phone the archive's switch goes under the tabs instead of out of sight. */
	.fb-tabs {
		flex-wrap: wrap;
		align-items: center;
		height: auto;
	}
	.fb-sourcetabs {
		display: flex;
		align-self: stretch;
		gap: inherit;
	}
	/* The page's width is the entries' (to a line that can still be read). */
	.fb-col {
		width: 100%;
		max-width: 1360px;
	}
	.fb-states {
		max-width: 100%;
		margin-left: auto;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.fb-views {
		margin-left: auto;
	}
	.fb-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
		min-height: 32px;
	}
	.fb-head.can-edit {
		padding-left: var(--s4);
	}
	.fb-draft {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.fb-draft + .fb-draft {
		padding-top: var(--s3);
		border-top: 1px solid var(--line);
	}
	.fb-list {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.fb-list > li + li {
		border-top: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
	}
	.fb-entry {
		display: flex;
		align-items: flex-start;
		gap: var(--s2);
		padding: var(--s4);
	}
	.fb-entry.is-landed {
		background: var(--accent-soft);
	}
	.fb-entry.is-selected {
		background: var(--select-soft, var(--accent-soft));
	}
	.fb-check {
		flex: none;
		padding-top: 2px;
	}
	.fb-main {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--s1);
		min-width: 0;
	}
	.fb-title-line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s1) var(--s2);
		min-width: 0;
	}
	.fb-title {
		min-width: 0;
		font-size: var(--text-lg);
		font-weight: 500;
		overflow-wrap: anywhere;
	}
	.fb-wrap {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.fb-body {
		display: -webkit-box;
		margin: 0;
		overflow: hidden;
		white-space: pre-wrap;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 4;
		line-clamp: 4;
	}
	.fb-made {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s1) var(--s4);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.fb-made-state {
		display: inline-flex;
		margin: 0 var(--s1);
		vertical-align: middle;
	}
	.fb-actions {
		display: flex;
		flex: none;
		align-items: center;
		gap: 2px;
	}
	.fb-more {
		display: flex;
	}
	.fb-sources {
		display: flex;
		flex-direction: column;
	}
	.fb-source {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2) var(--s4);
		padding: var(--s3) 0;
	}
	.fb-source + .fb-source {
		border-top: 1px solid var(--line);
	}
	.fb-source.is-stacked {
		flex-direction: column;
		align-items: stretch;
		gap: var(--s2);
	}
	.fb-source-main {
		display: flex;
		flex: 1 1 240px;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.fb-strong {
		font-weight: 500;
	}
	.fb-code {
		flex: 1;
		min-width: 0;
		padding: var(--s1) var(--s2);
		border-radius: var(--r-2);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
		overflow-wrap: anywhere;
	}
	.fb-pre {
		overflow-x: auto;
		white-space: pre;
	}
	.fb-p {
		margin: 0;
	}
	.fb-wrap-row {
		flex-wrap: wrap;
	}
	.fb-publish {
		gap: var(--s3);
	}
	.fb-error {
		margin: 0;
		color: var(--danger-text);
	}
	@media (max-width: 640px) {

		.fb-entry {
			flex-wrap: wrap;
		}
		.fb-actions {
			width: 100%;
			padding-left: 28px;
		}
		.fb-views {
			margin-left: 0;
		}
	}
</style>
