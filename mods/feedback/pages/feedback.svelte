<script lang="ts">
	/*
	 * Feedback: what people sent this workspace through its hosted form and the API, and (when an instance admin
	 * sends it here, under Admin, Feedback) through Yard's own Feedback button, and the follow-ups a project's report
	 * left open when the project was closed, each naming that project. The page opens on what people sent; where feedback
	 * comes from (the hosted form, the API) is under Settings.
	 */
	import { tick, untrack } from "svelte";
	import { goto, replaceState } from "$app/navigation";
	import { page } from "$app/state";
	import { feedbackHeadline, feedbackRunnerLine } from "@yard/shared";
	import { Banner, Button, Checkbox, DialogBody, DialogFooter, DialogHeader, Dot, EmptyState, Icon, IconButton, Menu, MenuDivider, MenuItem, Modal, PageHeader, RemovedRow, Segmented, Select, SelectionBar, Spinner, Status, Tag, TextArea, TextField, Toggle, collapse, contextMenuAt, flip, type MenuPoint, type StatusTone } from "@yard/shared/ui";
	import MakeFeedbackDialog from "../lib/MakeFeedbackDialog.svelte";
	import { FeedbackMakeDialog } from "../lib/make-dialog.svelte.ts";
	import { FeedbackInbox, type FeedbackEntry, type FeedbackSourceFilter, type FeedbackStateFilter } from "../lib/inbox.svelte.ts";
	import { UNDO_MS, undoDeletes } from "@yard/web/lib/state/undo-delete.svelte.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import { viewRegistry } from "@yard/web/lib/views/registry.svelte.ts";
	import { projectStatus } from "@yard/web/lib/workspace/project-groups.ts";
	import { relativeTime } from "@yard/web/lib/workspace/time.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("feedback")));

	// svelte-ignore state_referenced_locally
	const inbox = new FeedbackInbox({ workspaceId: workspace.id, workspaceName: workspace.name, canEdit: () => session.canEdit, toast: (text, tone, action) => session.toast(text, tone, action), scope: `/${page.params.org}/w/${page.params.workspace}` });
	$effect(() => () => inbox.dispose());
	$effect(() => {
		void workspace.id;
		untrack(() => void inbox.start());
		return () => inbox.remember();
	});

	// The source and state shown are in the address (`?source=follow-ups&state=done`): the sidebar's Feedback list links
	// to them, and a reload keeps them.
	const SOURCES: readonly FeedbackSourceFilter[] = ["feedback", "follow-ups", "all"];
	const STATES: readonly FeedbackStateFilter[] = ["all", "new", "seen", "in_progress", "done"];
	$effect(() => {
		const source = page.url.searchParams.get("source");
		const state = page.url.searchParams.get("state");
		untrack(() => {
			if (source && SOURCES.includes(source as FeedbackSourceFilter) && source !== inbox.source) inbox.filterSource(source as FeedbackSourceFilter);
			if (state && STATES.includes(state as FeedbackStateFilter) && state !== inbox.state) inbox.filter(state as FeedbackStateFilter);
		});
	});
	$effect(() => {
		const source = inbox.source;
		const state = inbox.state;
		untrack(() => {
			const url = new URL(page.url.href);
			if (url.searchParams.get("source") === source && url.searchParams.get("state") === state) return;
			url.searchParams.set("source", source);
			url.searchParams.set("state", state);
			try {
				replaceState(url, page.state);
			} catch {
				// Before the router is ready: the address catches up on the next change.
			}
		});
	});
	// What the sidebar's Feedback list counts, while this page is open.
	$effect(() => {
		session.feedbackViews = { source: inbox.source, state: inbox.state, sources: { ...inbox.sourceCounts }, states: { ...inbox.stateCounts } };
	});
	$effect(() => () => (session.feedbackViews = null));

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
	const states = $derived(
		(["all", "new", "seen", "in_progress", "done"] as const).map((value) => ({ value, label: `${value === "all" ? "All" : STATUS[value].label} ${inbox.stateCounts[value]}` })),
	);
	/** Where the entries come from, the page's tabs: "Feedback 4", "Follow-ups 2", "All 6". */
	const sources = $derived(([["feedback", "Feedback"], ["follow-ups", "Follow-ups"], ["all", "All"]] as const).map(([value, label]) => ({ value, label, count: inbox.sourceCounts[value] })));
	const shown = $derived(inbox.shown ?? []);
	/** What the list shows when the filters hide every entry: "No new follow-ups". */
	const hiddenTitle = $derived(`No ${inbox.state === "all" ? "" : `${STATUS[inbox.state].label.toLowerCase()} `}${inbox.source === "follow-ups" ? "follow-ups" : inbox.source === "feedback" ? "feedback" : "entries"}`);
	const form = $derived(inbox.form);
	const draft = $derived(inbox.draft);
	/** Who marked it seen, in progress or done, and when: a person, or the project made from it (started, then merged). */
	function statusBy(e: FeedbackEntry): string | null {
		const by = e.statusBy;
		if (!by || e.status === "new") return null;
		const when = e.statusAt ? `, ${relativeTime(e.statusAt)}` : "";
		if (by.project && e.status === "done") return `Done when ${by.project.title} was merged${when}`;
		if (by.project) return `${STATUS[e.status].label} since ${by.name} started ${by.project.title}${when}`;
		return `${STATUS[e.status].label} by ${by.name}${when}`;
	}
	/** A project made from an entry, as the sidebar says it ("Working", "Ready for PR", "Merged"…), while it is open in this workspace. */
	function projectState(m: FeedbackEntry["made"][number]): { label: string; tone: StatusTone } | null {
		if (m.kind !== "project" || m.removed) return null;
		const container = session.containerState?.byId(m.id);
		return container ? projectStatus(container) : null;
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
	/** An entry's Make menu (Prototype, Write spec, Start work) or its More menu (the other marks, Archive, Delete), with the button it hangs off. */
	let menu = $state<{ kind: "make" | "more"; entry: FeedbackEntry; anchor: HTMLElement; point?: MenuPoint } | null>(null);
	const openMenu = (kind: "make" | "more", entry: FeedbackEntry, event: MouseEvent) => (menu = menu?.kind === kind && menu.entry.id === entry.id ? null : { kind, entry, anchor: event.currentTarget as HTMLElement });
	/** A right-click on an entry opens its More menu at the pointer. */
	function menuAt(entry: FeedbackEntry, event: MouseEvent) {
		if (!inbox.canEdit || (event.target as Element).closest("a, input, textarea")) return;
		const at = contextMenuAt(event);
		if (!at) return;
		const row = event.currentTarget as HTMLElement;
		menu = { kind: "more", entry, anchor: row.querySelector<HTMLElement>("[data-feedback-more] button") ?? row, point: at.point };
	}

	// ── Making something from an entry, or from the selected entries together ──
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const picked = $derived(inbox.selected);
	/**
	 * "Prototype", "Write spec" and "New project": the start box in a dialog over the inbox, with the entries as its text
	 * and as a chip. Nothing is made until it is sent there; what it makes is said in a toast with a link to it, listed on
	 * the entries, and the inbox stays open for the next one.
	 */
	let making = $state.raw<FeedbackMakeDialog | null>(null);
	/** What had the focus when the dialog opened (the Make button, the selection bar): it gets it back. */
	let makeFrom: HTMLElement | null = null;
	function make(entries: FeedbackEntry[], mode: "work" | "prototype", specFirst = false, from?: HTMLElement | null) {
		making?.dispose();
		makeFrom = from ?? (document.activeElement as HTMLElement | null);
		making = new FeedbackMakeDialog({
			session,
			entries,
			mode,
			specFirst,
			host: page.url.host,
			base,
			onmade: () => void inbox.load(),
			ondone: () => {
				inbox.clearSelection();
				closeMake();
			},
		});
	}
	function closeMake() {
		making?.dispose();
		making = null;
		const back = makeFrom;
		makeFrom = null;
		requestAnimationFrame(() => back?.isConnected && back.focus());
	}
	// Leaving the page lets the dialog's draft go.
	$effect(() => () => untrack(() => making)?.dispose());
	// A project made from entries here is listed on them: the inbox loads again to show it.
	$effect(() => {
		if (session.work?.feedbackLinked) untrack(() => void inbox.load());
	});
	const madeLabel = (m: FeedbackEntry["made"][number]) => (m.kind === "project" ? `Project: ${m.title}` : m.kind === "task" ? `Ticket${m.ref ? ` ${m.ref}` : ""}: ${m.title}` : "Prototype");

	// ── A ticket from an entry: offered while the Tickets mod is on in this workspace (its views are registered then) ──
	const ticketsOn = $derived(viewRegistry.views.some((v) => v.mod === "tickets"));
	const openTickets = () => void goto(`${base}/tickets`);
	const makeTickets = (entries: FeedbackEntry[]) => inbox.makeTickets(entries, page.url.host, openTickets);

	// ── "Open in workspace" from the admin inbox: `?entry=<id>` lands on that entry, in the archive when it is there ──
	const wanted = $derived(page.url.searchParams.get("entry"));
	let landed = $state<string | null>(null);
	let searched = false;
	$effect(() => {
		const id = wanted;
		const entries = inbox.entries;
		if (!id || !entries || landed === id) return;
		if (entries.some((e) => e.id === id)) {
			landed = id;
			// The filters would hide it.
			if (!inbox.shown?.some((e) => e.id === id))
				untrack(() => {
					inbox.filterSource("all");
					inbox.filter("all");
				});
			requestAnimationFrame(() => document.querySelector(`[data-feedback-entry-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center" }));
		} else if (!searched) {
			// Not in this list: it may have been archived since.
			searched = true;
			untrack(() => inbox.show(inbox.view === "inbox" ? "archived" : "inbox"));
		}
	});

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
	let settingsOpen = $state(false);
	let apiOpen = $state(false);
	const example = $derived(`curl -X POST ${inbox.apiUrl} \\
  -H "Authorization: Bearer $YARD_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"kind":"bug","title":"Export fails over 10 MB","body":"Steps to reproduce","email":"sam@example.com","page":"/exports"}'`);
	const formExample = $derived(form ? `curl -X POST ${form.submitUrl} \\
  -H "Content-Type: application/json" \\
  -d '{"kind":"feature","title":"Dark mode"}'` : "");
	const ROW = "flex flex-wrap items-center gap-x-4 gap-y-2 py-[12px]";
	/** Connect an app: what to tell an agent in a project on the app's repository, and the one variable the app needs. */
	const CONNECT_ASK = "Connect Yard feedback with this app";
	const connectVariable = $derived(form ? `YARD_FEEDBACK_URL=${form.submitUrl}` : "");
	const CODE = "min-w-0 flex-1 rounded-control border border-line bg-bg px-2 py-1 font-mono text-small text-fg [overflow-wrap:anywhere]";
</script>

<svelte:head><title>Feedback · {workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="feedback" data-feedback-loaded={inbox.entries !== null} data-feedback-count={inbox.entries?.length ?? 0}>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[1000px] flex-col gap-5 px-8 pb-16 pt-6 max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			<PageHeader bold title="Feedback" description="What people sent from the form and the API, and the follow-ups closed projects left open.">
				{#snippet action()}
					{#if form}<span data-feedback-form-state={form.published ? "published" : "draft"}><Status label={form.published ? "Form published" : "Form draft"} tone={form.published ? "ok" : "neutral"} variant="plain" /></span>{/if}
					<span data-feedback-settings><Button variant="secondary" size="sm" onclick={() => (settingsOpen = true)}><Icon name="settings" size={16} />Settings</Button></span>
				{/snippet}
			</PageHeader>

			<section class="flex flex-col gap-3" aria-label="Entries">
				<!-- Which kind of entry the list shows is the main choice: the page's tabs. -->
				<div role="tablist" aria-label="Filter by source" class="flex flex-none gap-0.5 overflow-x-auto border-b border-line [scrollbar-width:none]" data-feedback-sources-filter={inbox.source}>
					{#each sources as tab (tab.value)}
						{@const active = tab.value === inbox.source}
						<button
							type="button"
							role="tab"
							aria-selected={active}
							class={["-mb-px flex min-h-11 flex-none items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-small transition-colors duration-150 focus-visible:-outline-offset-2", active ? "border-accent-text font-bold text-fg" : "border-transparent font-medium text-fg-muted hover:text-fg"]}
							onclick={() => inbox.filterSource(tab.value)}
							data-feedback-source-tab={tab.value}
						>
							{tab.label}{#if inbox.entries}<span class="font-normal text-fg-muted">{tab.count}</span>{/if}
						</button>
					{/each}
				</div>
				<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
					{#if inbox.entries?.length}
						<span data-feedback-states={inbox.state}><Segmented label="Filter by state" items={states} value={inbox.state} onchange={(v) => inbox.filter(v as FeedbackStateFilter)} /></span>
					{/if}
					<span class="ml-auto"><Segmented label="Feedback lists" items={views} value={inbox.view} onchange={(v) => inbox.show(v as "inbox" | "archived")} /></span>
				</div>
				{#if inbox.error}
					<Banner tone="red">
						The feedback could not be read: {inbox.error}
						{#snippet action()}<Button variant="secondary" size="sm" onclick={() => void inbox.load()}>Try again</Button>{/snippet}
					</Banner>
				{:else if !inbox.entries}
					<div class="flex items-center gap-2 text-body text-fg-muted"><Spinner />Reading the feedback</div>
				{:else if inbox.entries.length === 0 && inbox.removed.length === 0}
					{#if inbox.view === "archived"}
						<EmptyState title="Nothing archived">Entries you archive from the inbox show up here.</EmptyState>
					{:else}
						<EmptyState title="No feedback yet">
							{form?.published ? "Share the form's link, or send entries through the API. They show up here." : "Publish the form under Settings and share its link, or send entries through the API. They show up here."}
						</EmptyState>
					{/if}
				{:else if inbox.rows.length === 0}
					<EmptyState title={hiddenTitle}>
						{#if inbox.state === "all"}None of the {inbox.view === "archived" ? "archived entries" : "entries in the inbox"} is {inbox.source === "follow-ups" ? "a follow-up of a closed project" : "feedback people sent"}.{:else}None of the {inbox.view === "archived" ? "archived entries" : "entries in the inbox"} {inbox.source === "all" ? "" : inbox.source === "follow-ups" ? "that are follow-ups " : "that people sent "}is marked {STATUS[inbox.state].label.toLowerCase()}.{/if}
						{#snippet action()}<Button variant="secondary" size="sm" onclick={() => { inbox.filterSource("all"); inbox.filter("all"); }}>Show all</Button>{/snippet}
					</EmptyState>
				{:else}
					<div class="flex flex-col rounded-panel border border-line bg-surface">
						<div class={["flex min-h-10 items-center gap-[8px] border-b border-line py-[4px] pr-[14px] text-small text-fg-muted", inbox.canEdit ? "pl-[8px]" : "pl-[14px]"]} data-feedback-select-all={inbox.canEdit || undefined}>
							{#if inbox.canEdit}<Checkbox checked={inbox.allSelected} label={inbox.allSelected ? "Select none" : "Select all"} onchange={(on) => inbox.selectAll(on)} />{/if}
							<span aria-live="polite">{listed}</span>
						</div>
						<ul class="m-0 flex list-none flex-col divide-y divide-line p-0 focus:outline-none" tabindex="-1" data-feedback-entries={inbox.view}>
							<!-- An entry that leaves collapses in place and the rows below slide up; a deleted, archived or marked one leaves a removed row with Undo where it was. -->
							{#each inbox.rows as row (row.key)}
								{@const e = row.kind === "entry" ? row.entry : null}
								{@const gone = row.kind === "removed" ? row.removed : null}
								<li
									animate:flip={motion}
									out:collapse={motion}
									class={gone ? "block" : ["flex items-start gap-[8px] py-[12px] pr-[14px] max-sm:flex-wrap", inbox.canEdit ? "pl-[8px]" : "pl-[14px]", e && landed === e.id && "bg-accent-subtle"]}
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
										ms={UNDO_MS}
										keys={undoDeletes.undoKeys.keys}
										ariaKeys={undoDeletes.undoKeys.ariaKeys}
										focus={inbox.focusRemoved === gone.id}
										onundo={() => inbox.undoRemoved(gone.id)}
										onhold={(by, held) => inbox.holdRemoved(gone.id, by, held)}
										onleave={(el) => void focusAfter(el, gone.key)}
									/>
								{:else if e}
									{#if inbox.canEdit}<Checkbox checked={inbox.selection.has(e.id)} label={`Select "${feedbackHeadline(e)}"`} onchange={(on) => inbox.toggle(e.id, on)} />{/if}
									<div class={["flex min-w-0 flex-1 flex-col gap-[4px]", inbox.canEdit && "pt-[5px]"]}>
										<!-- The title first, with its state beside it: a dot while it is new, the state's chip after that. -->
										<div class="flex min-w-0 flex-wrap items-center gap-x-[8px] gap-y-[4px]">
											{#if e.status === "new"}<Dot tone="info" label="New" data-tip="New" />{/if}
											<span class="min-w-0 text-body font-medium text-fg [overflow-wrap:anywhere]">{feedbackHeadline(e)}</span>
											{#if e.status !== "new"}<Status label={STATUS[e.status].label} tone={STATUS[e.status].tone} />{/if}
											{#if e.context?.area === "environment"}<Tag>Environment</Tag>{/if}
											{#if e.context?.by === "agent"}<Tag>Sent by an agent</Tag>{/if}
										</div>
										<span class="min-w-0 text-small text-fg-muted [overflow-wrap:anywhere]" data-feedback-meta>
											{meta(e)}{#if e.from}{" · "}<span data-feedback-from={e.from.removed ? "removed" : "project"}>{#if !e.from.removed && e.from.slug}from <a class="text-accent-text no-underline hover:underline" href={session.containerHref(e.from.slug)}>{e.from.title}</a>{:else}from {e.from.title} (removed){/if}</span>{/if}
										</span>
										{#if statusBy(e)}<span class="text-small text-fg-muted" data-feedback-status-by={e.statusBy?.project ? "project" : "person"}>{statusBy(e)}</span>{/if}
										{#if e.body}<p class="m-0 line-clamp-2 whitespace-pre-wrap text-body text-fg-muted [overflow-wrap:anywhere]" title={e.body}>{e.body}</p>{/if}
										{#if e.context?.appVersion || e.context?.viewport}
											<span class="text-small text-fg-muted">{[e.context?.appVersion ? `App ${e.context.appVersion}` : "", e.context?.viewport ? `${e.context.viewport.w}×${e.context.viewport.h}` : ""].filter(Boolean).join(", ")}</span>
										{/if}
										{#if e.context?.runner}<span class="font-mono text-small text-fg-muted">{feedbackRunnerLine(e.context.runner)}</span>{/if}
										{#if e.made.length > 0}
											<ul class="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-small" aria-label="Made from this entry" data-feedback-made={e.made.length}>
												{#each e.made as m (m.kind + m.id)}
													<li class="min-w-0 [overflow-wrap:anywhere]" data-feedback-made-kind={m.kind} data-feedback-made-removed={m.removed || undefined}>
														{#if m.removed}
															<span class="text-fg-muted">{madeLabel(m)} (removed)</span>
														{:else if m.kind === "task"}
															<a class="text-accent-text no-underline hover:underline" href={`${base}/tickets`} title={m.title}>{madeLabel(m)}</a>
														{:else if m.kind === "project" && m.slug}
															{@const state = projectState(m)}
															<a class="text-accent-text no-underline hover:underline" href={session.containerHref(m.slug)}>{madeLabel(m)}</a>
															{#if state}<span class="mx-[4px] inline-flex align-middle" data-feedback-made-state={state.label}><Status label={state.label} tone={state.tone} variant="plain" /></span>{/if}
														{:else}
															<a class="text-accent-text no-underline hover:underline" href={`${base}/prototypes/${m.id}`} title={m.title}>{madeLabel(m)}</a>
														{/if}
														<span class="text-fg-muted">{m.by ? `by ${m.by.name}, ` : ""}{relativeTime(m.at)}</span>
													</li>
												{/each}
											</ul>
										{/if}
									</div>
									{#if inbox.canEdit}
										<!-- Make (hidden once it is done), Mark done, and the rest under More. On a phone they go under the text. -->
										<div class="flex flex-none items-center gap-[2px] max-sm:w-full max-sm:pl-[40px]" data-feedback-actions>
											{#if makes([e])}<span data-feedback-make><Button variant="secondary" size="sm" class={menu?.kind === "make" && menu.entry.id === e.id ? "bg-surface-active" : ""} onclick={(event) => openMenu("make", e, event)}>Make<Icon name="chevron-down" size={14} /></Button></span>{/if}
											{#if e.status !== "done"}<IconButton label="Mark done" disabled={inbox.busy !== null} onclick={() => void inbox.setStatus(e.id, "done")}><Icon name="check" size={16} /></IconButton>{/if}
											<span class="flex" data-feedback-more><IconButton label="More" active={menu?.kind === "more" && menu.entry.id === e.id} onclick={(event) => openMenu("more", e, event)}><Icon name="ellipsis" size={16} /></IconButton></span>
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
											{ id: "work", label: "New project", group: "make" },
											...(ticketsOn ? [{ id: "ticket", label: picked.length === 1 ? "Ticket" : "Ticket each", group: "make", disabled: inbox.busy !== null }] : []),
										]
									: []),
								...(["new", "seen", "done"] as const).map((status) => ({ id: `mark:${status}`, label: `Mark ${status}`, tone: "ghost" as const, group: "mark", disabled: inbox.busy !== null || picked.every((e) => e.status === status) })),
								{ id: "archive", label: inbox.view === "inbox" ? "Archive" : "Restore", tone: "ghost", group: "mark", disabled: inbox.busy !== null },
							]}
							onaction={(id) => {
								if (id === "prototype") make(picked, "prototype");
								else if (id === "spec") make(picked, "work", true);
								else if (id === "work") make(picked, "work");
								else if (id === "ticket") void makeTickets(picked).then((ok) => ok && inbox.clearSelection());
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
</div>

{#if menu?.kind === "make"}
	{@const entry = menu.entry}
	{@const anchor = menu.anchor}
	<Menu anchor={menu.anchor} placement="bottom-end" width={200} label={`Make from "${feedbackHeadline(entry)}"`} onclose={() => (menu = null)}>
		<MenuItem onselect={() => make([entry], "prototype", false, anchor)}>{#snippet leading()}<Icon name="square-dashed" size={16} class="flex-none text-fg-muted" />{/snippet}Prototype</MenuItem>
		<MenuItem onselect={() => make([entry], "work", true, anchor)}>{#snippet leading()}<Icon name="file" size={16} class="flex-none text-fg-muted" />{/snippet}Write spec</MenuItem>
		<MenuItem onselect={() => make([entry], "work", false, anchor)}>{#snippet leading()}<Icon name="play" size={16} class="flex-none text-fg-muted" />{/snippet}New project</MenuItem>
		{#if ticketsOn}
			<MenuItem disabled={inbox.busy !== null} onselect={() => void makeTickets([entry])}>{#snippet leading()}<Icon name="ticket" size={16} class="flex-none text-fg-muted" />{/snippet}Ticket</MenuItem>
		{/if}
	</Menu>
{:else if menu?.kind === "more"}
	{@const entry = menu.entry}
	<Menu anchor={menu.anchor} point={menu.point} placement="bottom-end" width={200} label={`More for "${feedbackHeadline(entry)}"`} onclose={() => (menu = null)}>
		{#if entry.status !== "seen"}<MenuItem disabled={inbox.busy !== null} onselect={() => void inbox.setStatus(entry.id, "seen")}>{#snippet leading()}<Icon name="eye" size={16} class="flex-none text-fg-muted" />{/snippet}Mark seen</MenuItem>{/if}
		{#if entry.status !== "new"}<MenuItem disabled={inbox.busy !== null} onselect={() => void inbox.setStatus(entry.id, "new")}>{#snippet leading()}<Icon name="circle" size={16} class="flex-none text-fg-muted" />{/snippet}Mark new</MenuItem>{/if}
		<MenuItem disabled={inbox.busy !== null} onselect={() => void inbox.setArchived(entry.id, !entry.archivedAt)}>{#snippet leading()}<Icon name="archive" size={16} class="flex-none text-fg-muted" />{/snippet}{entry.archivedAt ? "Restore" : "Archive"}</MenuItem>
		<MenuDivider />
		<MenuItem tone="danger" onselect={() => inbox.remove(entry.id)}>{#snippet leading()}<Icon name="trash-2" size={16} class="flex-none" />{/snippet}Delete</MenuItem>
	</Menu>
{/if}

{#if making}
	<MakeFeedbackDialog dialog={making} onclose={closeMake} />
{/if}

{#if settingsOpen}
	<Modal width={560} label="Feedback settings" sheet onclose={() => (settingsOpen = false)} data-feedback-dialog="settings">
		<DialogHeader title="Feedback settings" description="Where feedback comes from." />
		<DialogBody>
			{#if !inbox.settingsLoaded}
				<div class="flex items-center gap-2 text-body text-fg-muted"><Spinner />Reading the setup</div>
			{:else}
				<div class="flex flex-col divide-y divide-line" data-feedback-sources>
					<div class={ROW} data-feedback-source-row="form">
						<div class="flex min-w-0 flex-1 basis-[240px] flex-col gap-0.5">
							<span class="text-body font-medium text-fg">Hosted form</span>
							{#if form?.published}
								<a href={form.publicUrl} target="_blank" rel="noopener noreferrer" class="font-mono text-small text-accent-text no-underline hover:underline [overflow-wrap:anywhere]">{form.publicUrl}</a>
							{:else if form}
								<span class="text-small text-fg-muted">A draft: nobody can open it until you publish it.</span>
							{:else}
								<span class="text-small text-fg-muted">A page with a link of its own, where anyone can send an idea or a problem without an account.</span>
							{/if}
						</div>
						<Status label={form?.published ? "Published" : form ? "Draft" : "Not set up"} tone={form?.published ? "ok" : "neutral"} variant="plain" />
						{#if form?.published}<IconButton label="Copy link" onclick={() => void inbox.copy(form.publicUrl, "the form's link")}><Icon name="copy" size={16} /></IconButton>{/if}
						{#if inbox.canEdit}<span data-feedback-edit-form><Button variant={form ? "secondary" : "primary"} size="sm" onclick={() => inbox.editForm()}>{form ? "Edit form" : "Set up form"}</Button></span>{/if}
					</div>
					<div class={ROW} data-feedback-source-row="api">
						<div class="flex min-w-0 flex-1 basis-[240px] flex-col gap-0.5">
							<span class="text-body font-medium text-fg">API</span>
							<span class="text-small text-fg-muted">Send entries from your own product or support tool, with an API key.</span>
						</div>
						<Button variant="secondary" size="sm" onclick={() => (apiOpen = true)}>Show request</Button>
					</div>
					<div class="flex flex-col gap-2 py-[12px]" data-feedback-source-row="app">
						<div class="flex min-w-0 flex-col gap-0.5">
							<span class="text-body font-medium text-fg">Connect an app</span>
							<span class="text-small text-fg-muted">In a project on your app's repository, tell its agent this. It adds a feedback button and dialog in your app's own design that send here.</span>
						</div>
						<div class="flex items-center gap-2">
							<code class={CODE} data-feedback-connect-ask>{CONNECT_ASK}</code>
							<IconButton label="Copy what to tell the agent" onclick={() => void inbox.copy(CONNECT_ASK, "what to tell the agent")}><Icon name="copy" size={16} /></IconButton>
						</div>
						{#if form}
							<span class="text-small text-fg-muted">Then set this variable for the app's server{form.published ? "" : ". The form is a draft: publish it, or the app's entries are refused"}.</span>
							<div class="flex items-center gap-2">
								<code class={CODE} data-feedback-connect-variable>{connectVariable}</code>
								<IconButton label="Copy the variable" onclick={() => void inbox.copy(connectVariable, "the variable")}><Icon name="copy" size={16} /></IconButton>
							</div>
						{:else}
							<span class="text-small text-fg-muted">The app sends to the hosted form's address: set up the form first, then set YARD_FEEDBACK_URL for the app's server.</span>
						{/if}
					</div>
				</div>
			{/if}
		</DialogBody>
		<DialogFooter><Button variant="secondary" onclick={() => (settingsOpen = false)}>Close</Button></DialogFooter>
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
			<label class="flex items-center gap-3 text-body text-fg">
				<Toggle label="Published" checked={draft.published} onchange={(on) => (draft.published = on)} />
				<span>Published <span class="text-fg-muted">{draft.published ? "(anyone with the link can send)" : "(a draft only you see)"}</span></span>
			</label>
			{#if inbox.draftError}<p class="m-0 text-small text-danger-text" role="alert">{inbox.draftError}</p>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => inbox.closeForm()}>Cancel</Button>
			<Button variant="primary" loading={inbox.busy === "form"} disabled={!draft.title.trim()} onclick={() => void inbox.saveForm()}>Save form</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if apiOpen}
	<Modal width={640} label="Send feedback through the API" sheet onclose={() => (apiOpen = false)} data-feedback-dialog="api">
		<DialogHeader title="Send feedback through the API" description="Entries sent this way show up in the inbox, labelled API." />
		<DialogBody>
			<div class="flex flex-col gap-2">
				<p class="m-0 text-body text-fg">With an API key that has the write scope. Give a title, details or both; kind is feature, bug or other.</p>
				<pre class="m-0 overflow-x-auto rounded-control border border-line bg-bg p-3 font-mono text-small text-fg">{example}</pre>
				<div class="flex flex-wrap gap-2">
					<Button variant="secondary" size="sm" onclick={() => void inbox.copy(example, "the request")}>Copy request</Button>
					<Button variant="ghost" size="sm" href="/{page.params.org}/settings/api-keys">Open API keys</Button>
					<Button variant="ghost" size="sm" href="/docs/api">Read the API reference</Button>
				</div>
			</div>
			{#if form?.published}
				<div class="flex flex-col gap-2">
					<p class="m-0 text-body text-fg">Without a key, to the published form's address. Send it from a server: a browser on another site is refused.</p>
					<pre class="m-0 overflow-x-auto rounded-control border border-line bg-bg p-3 font-mono text-small text-fg">{formExample}</pre>
					<div><Button variant="secondary" size="sm" onclick={() => void inbox.copy(formExample, "the request")}>Copy request</Button></div>
				</div>
			{/if}
		</DialogBody>
		<DialogFooter><Button variant="secondary" onclick={() => (apiOpen = false)}>Close</Button></DialogFooter>
	</Modal>
{/if}

