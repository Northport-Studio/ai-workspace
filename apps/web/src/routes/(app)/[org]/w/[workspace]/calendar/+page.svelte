<script lang="ts">
	/*
	 * Calendar: my entries and the ones shared with the workspace, with cycle key dates, the due dates of my tasks and
	 * the days docs and messages mention — none of those stored as entries. Week and month views; "Mine" and
	 * "Workspace" filter. An entry is private until "Share with workspace"; its notes take mentions, which link back.
	 * On a phone the week is a list of days and the month a grid of dots.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
	import { Button, Checkbox, EmptyState, Icon, IconButton, PageHeader, Segmented, TextArea, TextField, cx } from "@yard/shared/ui";
	import { CalendarState, dayLabel, datesOn, entriesOn, localDay, monthGrid, weekDays, type CalendarScope, type CalendarView } from "#lib/calendar/calendar.svelte.ts";
	import { api, unwrap } from "#lib/api.ts";
	import { today } from "#lib/plan/plan.svelte.ts";
	import { resultHref } from "#lib/search/search.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import type { LinkedRow } from "@yard/shared/ui";
	import { EntityLinked } from "#lib/links/entity-linked.svelte.ts";
	import EntityLinkedPanel from "#lib/links/EntityLinkedPanel.svelte";

	const session = useSession();
	$effect(() => untrack(() => session.setView("calendar")));
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspaceId = $derived(session.workspace?.id ?? "");
	const cal = $derived(workspaceId ? new CalendarState(workspaceId, session.user.id) : null);
	$effect(() => {
		if (!cal) return;
		const day = page.url.searchParams.get("day");
		const ref = page.url.searchParams.get("ref");
		untrack(() => {
			if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) cal.day = day;
			// From search or a backlink: the entry's day, with the entry open.
			if (ref?.startsWith("calendar-entry:"))
				void unwrap(api.GET("/v1/calendar-entries/{id}", { params: { path: { id: ref.slice("calendar-entry:".length) } } }))
					.then((entry) => {
						cal.day = localDay(entry.startsAt);
						void cal.load();
						edit(entry);
					})
					.catch(() => (cal.error = "That calendar entry is not yours to see, or no longer exists."));
		});
		return cal.start();
	});

	const now = today();
	const days = $derived(cal ? weekDays(cal.day) : []);
	const grid = $derived(cal ? monthGrid(cal.day) : []);
	const title = $derived(cal ? (cal.view === "week" ? `${dayLabel(days[0]!)} – ${dayLabel(days[6]!)}` : new Date(`${cal.day}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })) : "Calendar");

	const KIND: Record<CalendarDate["kind"], { icon: "target" | "check" | "file-text"; tone: string }> = {
		point: { icon: "target", tone: "text-accent-text" },
		phase: { icon: "target", tone: "text-accent-text" },
		due: { icon: "check", tone: "text-warn-text" },
		mention: { icon: "file-text", tone: "text-fg-muted" },
	};
	const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

	// ── An entry: new on a day, or one of mine opened ───────────────────
	type Draft = { id: string | null; title: string; notes: string; day: string; start: string; end: string; allDay: boolean; shared: boolean };
	let draft = $state<Draft | null>(null);
	let open = $state<CalendarEntryDto | null>(null);
	const blank = (day: string): Draft => ({ id: null, title: "", notes: "", day, start: "09:00", end: "10:00", allDay: false, shared: false });
	function edit(entry: CalendarEntryDto) {
		if (!entry.mine) {
			open = entry;
			draft = null;
			return;
		}
		open = null;
		const pad = (iso: string) => new Date(iso).toTimeString().slice(0, 5);
		draft = { id: entry.id, title: entry.title, notes: entry.notes ?? "", day: localDay(entry.startsAt), start: pad(entry.startsAt), end: pad(entry.endsAt), allDay: entry.allDay, shared: entry.visibility === "workspace" };
	}
	async function save() {
		if (!cal || !draft?.title.trim()) return;
		const at = (hm: string) => new Date(`${draft!.day}T${hm}:00`).toISOString();
		const body = { title: draft.title.trim(), notes: draft.notes.trim() || null, startsAt: at(draft.allDay ? "00:00" : draft.start), endsAt: at(draft.allDay ? "23:59" : draft.end), allDay: draft.allDay, visibility: draft.shared ? ("workspace" as const) : ("private" as const) };
		const done = draft.id ? await cal.update(draft.id, body) : await cal.create(body);
		if (done) draft = null;
	}

	// ── The open entry's Linked panel: its links, attachments and comments ──
	const entryId = $derived(draft?.id ?? open?.id ?? null);
	const entryTitle = $derived(draft?.id ? draft.title : (open?.title ?? ""));
	let entryLinked = $state<EntityLinked | null>(null);
	$effect(() => {
		const id = entryId;
		if (!id || !workspaceId) return;
		const state = new EntityLinked(workspaceId, `calendar-entry:${id}`, { label: () => entryTitle, titles: (key) => cal?.entries.find((e) => key === `calendar-entry:${e.id}`)?.title, toast: (text) => session.toast(text, "error") });
		entryLinked = state;
		const stop = untrack(() => state.start());
		return () => {
			stop();
			if (entryLinked === state) entryLinked = null;
		};
	});
	/** Another entry opens here; anything else on its own page. */
	function openLinked(row: LinkedRow) {
		const entry = cal?.entries.find((e) => row.key === `calendar-entry:${e.id}`);
		if (entry) return edit(entry);
		void goto(resultHref({ ref: row.key }, base));
	}

	const SCOPES: { value: CalendarScope; label: string }[] = [
		{ value: "all", label: "All" },
		{ value: "mine", label: "Mine" },
		{ value: "workspace", label: "Workspace" },
	];
	const VIEWS: { value: CalendarView; label: string }[] = [
		{ value: "week", label: "Week" },
		{ value: "month", label: "Month" },
	];
</script>

{#snippet dateRow(d: CalendarDate)}
	<a href={resultHref({ ref: d.ref }, base)} class="flex min-w-0 items-center gap-1 rounded px-1 text-small hover:bg-bg-hover" title={d.detail ?? undefined} data-calendar-date={d.kind}>
		<Icon name={KIND[d.kind].icon} size={12} class={cx("shrink-0", KIND[d.kind].tone)} />
		<span class="truncate">{d.kind === "point" || d.kind === "phase" ? `${d.at ? `${d.at} ` : ""}${d.label} · ${d.detail}` : d.kind === "due" ? `${d.detail} ${d.label}` : d.label}</span>
	</a>
{/snippet}

{#snippet entryRow(entry: CalendarEntryDto)}
	<button type="button" class={cx("flex w-full min-w-0 items-center gap-1 rounded px-1 text-left text-small hover:bg-bg-hover", entry.visibility === "private" && "italic")} onclick={() => edit(entry)} data-calendar-entry={entry.id}>
		<span class={cx("size-1.5 shrink-0 rounded-full", entry.mine ? "bg-accent" : "bg-fg-muted")}></span>
		<span class="truncate">{entry.allDay ? "" : `${time(entry.startsAt)} `}{entry.title}{entry.mine ? "" : ` · ${entry.owner.name}`}</span>
	</button>
{/snippet}

<div class="flex h-full min-h-0 flex-col" data-calendar>
	<PageHeader variant="bar" bold {title} description="My entries, shared entries, key dates and due dates">
		{#snippet action()}
			<div class="flex flex-wrap items-center gap-2">
				<IconButton label="Previous" size={28} onclick={() => cal?.go(-1)}><Icon name="chevron-left" size={14} /></IconButton>
				<Button size="sm" variant="ghost" onclick={() => cal?.go(0)}>Today</Button>
				<IconButton label="Next" size={28} onclick={() => cal?.go(1)}><Icon name="chevron-right" size={14} /></IconButton>
				<Segmented label="View" items={VIEWS} value={cal?.view ?? "week"} onchange={(v) => cal?.show(v as CalendarView)} />
				<Segmented label="Show" items={SCOPES} value={cal?.scope ?? "all"} onchange={(v) => cal?.show(cal.view, v as CalendarScope)} />
				<Button size="sm" variant="secondary" onclick={() => (draft = blank(cal?.day ?? now))} data-calendar-new><Icon name="plus" size={14} />Entry</Button>
			</div>
		{/snippet}
	</PageHeader>

	{#if cal?.error}<p class="px-4 py-2 text-small text-danger-text" role="alert">{cal.error}</p>{/if}

	{#if draft}
		<form class="mx-4 mt-3 flex flex-col gap-2 rounded-card border border-line p-3" onsubmit={(event) => (event.preventDefault(), save())} data-calendar-form>
			<TextField label="Title" value={draft.title} oninput={(v) => (draft!.title = v)} onenter={save} />
			<div class="flex flex-wrap items-end gap-2">
				<label class="flex flex-col gap-1 text-small text-fg-muted">Day<input type="date" class="h-8 rounded-control border border-line bg-bg px-2 text-small text-fg" bind:value={draft.day} /></label>
				{#if !draft.allDay}
					<label class="flex flex-col gap-1 text-small text-fg-muted">From<input type="time" class="h-8 rounded-control border border-line bg-bg px-2 text-small text-fg" bind:value={draft.start} /></label>
					<label class="flex flex-col gap-1 text-small text-fg-muted">To<input type="time" class="h-8 rounded-control border border-line bg-bg px-2 text-small text-fg" bind:value={draft.end} /></label>
				{/if}
				<Checkbox label="All day" checked={draft.allDay} onchange={(v) => (draft!.allDay = v)} />
				<Checkbox label="Share with workspace" checked={draft.shared} onchange={(v) => (draft!.shared = v)} />
			</div>
			<TextArea label="Notes" value={draft.notes} oninput={(v) => (draft!.notes = v)} placeholder="Mention a doc, task or project with [[…]] and it links back here" />
			<p class="text-small text-fg-muted">{draft.shared ? "Everyone in the workspace sees this entry." : "Only you see this entry."}</p>
			<div class="flex gap-2">
				<Button size="sm" type="submit" disabled={!draft.title.trim()}>{draft.id ? "Save" : "Add"}</Button>
				<Button size="sm" variant="ghost" onclick={() => (draft = null)}>Cancel</Button>
				{#if draft.id}<Button size="sm" variant="ghost" onclick={async () => (await cal?.remove(draft!.id!), (draft = null))}>Delete</Button>{/if}
			</div>
		</form>
		{#if entryLinked && draft.id && entryLinked.key === `calendar-entry:${draft.id}`}
			<EntityLinkedPanel state={entryLinked} title={draft.title || "Untitled"} canEdit={session.canEdit} me={session.user.id} onopen={openLinked} class="mx-4 mt-2 max-w-3xl rounded-card border border-line" />
		{/if}
	{/if}

	{#if open}
		<div class="mx-4 mt-3 flex flex-col gap-1 rounded-card border border-line p-3" data-calendar-open>
			<div class="flex items-center justify-between gap-2"><strong class="truncate">{open.title}</strong><IconButton label="Close" size={24} onclick={() => (open = null)}><Icon name="close" size={14} /></IconButton></div>
			<p class="text-small text-fg-muted">On {open.owner.name}'s calendar, {dayLabel(localDay(open.startsAt))}{open.allDay ? "" : ` · ${time(open.startsAt)}–${time(open.endsAt)}`}</p>
			{#if open.notes}<p class="whitespace-pre-wrap text-small">{open.notes}</p>{/if}
		</div>
		{#if entryLinked && entryLinked.key === `calendar-entry:${open.id}`}
			<EntityLinkedPanel state={entryLinked} title={open.title} canEdit={session.canEdit} me={session.user.id} onopen={openLinked} class="mx-4 mt-2 max-w-3xl rounded-card border border-line" />
		{/if}
	{/if}

	<div class="min-h-0 flex-1 overflow-auto p-4">
		{#if !cal?.loaded}
			<EmptyState title="Loading the calendar…" size="page">Your entries, shared entries, key dates and due dates.</EmptyState>
		{:else if cal.view === "week"}
			<div class="grid grid-cols-1 gap-2 md:grid-cols-7" data-calendar-week>
				{#each days as day (day)}
					{@const entries = entriesOn(cal.entries, day)}
					{@const dates = datesOn(cal.dates, day)}
					<section class={cx("flex min-h-0 flex-col gap-1 rounded-card border p-2 md:min-h-40", day === now ? "border-accent" : "border-line")} data-calendar-day={day}>
						<button type="button" class={cx("text-left text-small font-semibold", day === now ? "text-accent-text" : "text-fg")} onclick={() => (draft = blank(day))}>{dayLabel(day)}</button>
						{#each dates as d (`${d.kind}:${d.ref}:${d.label}`)}{@render dateRow(d)}{/each}
						{#each entries as entry (entry.id)}{@render entryRow(entry)}{/each}
						{#if !entries.length && !dates.length}<span class="text-small text-fg-muted md:hidden">Nothing</span>{/if}
					</section>
				{/each}
			</div>
		{:else}
			<div class="grid grid-cols-7 gap-px overflow-hidden rounded-card border border-line bg-line" data-calendar-month>
				{#each ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as name (name)}<div class="bg-bg px-1 py-1 text-center text-small text-fg-muted">{name}</div>{/each}
				{#each grid.flat() as day (day)}
					{@const entries = entriesOn(cal.entries, day)}
					{@const dates = datesOn(cal.dates, day)}
					{@const inMonth = day.slice(0, 7) === cal.day.slice(0, 7)}
					<button type="button" class={cx("flex min-h-12 min-w-0 flex-col gap-0.5 bg-bg p-1 text-left md:min-h-24", !inMonth && "opacity-50")} onclick={() => ((cal.day = day), cal.show("week"))} data-calendar-day={day}>
						<span class={cx("text-small", day === now ? "font-semibold text-accent-text" : "text-fg")}>{Number(day.slice(8))}</span>
						<span class="flex flex-wrap gap-0.5 md:hidden">
							{#each [...dates, ...entries] as _, i (i)}<span class="size-1.5 rounded-full bg-accent"></span>{/each}
						</span>
						<span class="hidden min-w-0 flex-col md:flex">
							{#each dates.slice(0, 2) as d (`${d.kind}:${d.ref}:${d.label}`)}<span class="truncate text-small {KIND[d.kind].tone}">{d.label}</span>{/each}
							{#each entries.slice(0, 2) as entry (entry.id)}<span class="truncate text-small">{entry.title}</span>{/each}
							{#if dates.length + entries.length > 4}<span class="text-small text-fg-muted">+{dates.length + entries.length - 4} more</span>{/if}
						</span>
					</button>
				{/each}
			</div>
		{/if}
	</div>
</div>
