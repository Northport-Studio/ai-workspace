<script lang="ts">
	/*
	 * Calendar: my entries and the ones shared with the workspace, with cycle key dates, the due dates of my tasks and
	 * the days docs and messages mention — none of those stored as entries. Week and month views; "Mine" and
	 * "Workspace" filter. An entry is private until "Share with workspace"; its notes take mentions, which link back.
	 * On a phone the week is a list of days and the month a grid of dots. Drawn with Pane classes and tokens.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
	import { Alert, Button, Checkbox, EmptyState, Icon, IconButton, PageShell, Segmented, Skeleton, TextArea, TextField } from "@yard/shared/ui";
	import { CalendarState, dayLabel, datesOn, entriesOn, localDay, monthCells, weekDays, type CalendarScope, type CalendarView } from "../lib/calendar.svelte.ts";
	import { api, unwrap } from "@yard/web/lib/api.ts";
	import { today } from "@yard/web/lib/plan/plan.svelte.ts";
	import { entityHref } from "@yard/shared/entity";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import type { LinkedRow } from "@yard/shared/ui";
	import { EntityLinked } from "@yard/web/lib/links/entity-linked.svelte.ts";
	import EntityLinkedPanel from "@yard/web/lib/links/EntityLinkedPanel.svelte";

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
	const weeks = $derived(cal ? monthCells(cal.day, now, cal.entries, cal.dates, 3) : []);
	const title = $derived(cal ? (cal.view === "week" ? `${dayLabel(days[0]!)} – ${dayLabel(days[6]!)}` : new Date(`${cal.day}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })) : "Calendar");

	const KIND: Record<CalendarDate["kind"], { icon: "target" | "check" | "file-text"; label: string }> = {
		milestone: { icon: "target", label: "Key date" },
		due: { icon: "check", label: "Due" },
		mention: { icon: "file-text", label: "Mentioned" },
	};
	const dateText = (d: CalendarDate) => (d.kind === "milestone" ? `${d.label} · ${d.detail}` : d.kind === "due" ? `${d.detail} ${d.label}` : d.label);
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
		void goto(entityHref(row.key, base));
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
	const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
</script>

{#snippet dateRow(d: CalendarDate)}
	<a href={entityHref(d.ref, base)} class="cal-line {d.kind}" title={d.detail ? `${KIND[d.kind].label}: ${d.detail}` : KIND[d.kind].label} data-calendar-date={d.kind}>
		<Icon name={KIND[d.kind].icon} size={12} class="p-i" />
		<span class="p-ell">{dateText(d)}</span>
	</a>
{/snippet}

{#snippet entryRow(entry: CalendarEntryDto)}
	<button type="button" class="cal-line entry" class:private={entry.visibility === "private"} class:theirs={!entry.mine} onclick={() => edit(entry)} data-calendar-entry={entry.id}>
		<span class="cal-dot" aria-hidden="true"></span>
		<span class="p-ell">{entry.allDay ? "" : `${time(entry.startsAt)} `}{entry.title}{entry.mine ? "" : ` · ${entry.owner.name}`}</span>
	</button>
{/snippet}

<div class="cal-page" data-calendar>
	<PageShell {title}>
		{#snippet actions()}
			<IconButton label="Previous" size={28} onclick={() => cal?.go(-1)}><Icon name="chevron-left" size={14} /></IconButton>
			<Button size="sm" variant="ghost" onclick={() => cal?.go(0)}>Today</Button>
			<IconButton label="Next" size={28} onclick={() => cal?.go(1)}><Icon name="chevron-right" size={14} /></IconButton>
			<Segmented size="sm" label="View" items={VIEWS} value={cal?.view ?? "week"} onchange={(v) => cal?.show(v as CalendarView)} />
			<Segmented size="sm" label="Show" items={SCOPES} value={cal?.scope ?? "all"} onchange={(v) => cal?.show(cal.view, v as CalendarScope)} />
			<Button size="sm" variant="primary" onclick={() => (draft = blank(cal?.day ?? now))} data-calendar-new><Icon name="plus" size={14} />Entry</Button>
		{/snippet}

		<div class="cal-body">
			{#if cal?.error}<Alert tone="danger" title="The calendar could not do that">{cal.error}</Alert>{/if}

			{#if draft}
				<form class="p-card cal-card" onsubmit={(event) => (event.preventDefault(), save())} data-calendar-form>
					<div class="p-card-head"><h2 class="p-h3">{draft.id ? "Edit entry" : "New entry"}</h2><IconButton label="Close" size={24} onclick={() => (draft = null)}><Icon name="x" size={14} /></IconButton></div>
					<div class="p-card-body cal-form">
						<TextField label="Title" value={draft.title} oninput={(v) => (draft!.title = v)} onenter={save} />
						<div class="cal-when">
							<div class="p-field">
								<label class="p-field-label" for="cal-day">Day</label>
								<label class="p-input sm"><input id="cal-day" type="date" bind:value={draft.day} /></label>
							</div>
							{#if !draft.allDay}
								<div class="p-field">
									<label class="p-field-label" for="cal-from">From</label>
									<label class="p-input sm"><input id="cal-from" type="time" bind:value={draft.start} /></label>
								</div>
								<div class="p-field">
									<label class="p-field-label" for="cal-to">To</label>
									<label class="p-input sm"><input id="cal-to" type="time" bind:value={draft.end} /></label>
								</div>
							{/if}
							<Checkbox label="All day" checked={draft.allDay} onchange={(v) => (draft!.allDay = v)} />
							<Checkbox label="Share with workspace" checked={draft.shared} onchange={(v) => (draft!.shared = v)} />
						</div>
						<TextArea label="Notes" value={draft.notes} oninput={(v) => (draft!.notes = v)} placeholder="Mention a doc, task or project with [[…]] and it links back here" />
						<p class="p-c2 cal-note">{draft.shared ? "Everyone in the workspace sees this entry." : "Only you see this entry."}</p>
					</div>
					<div class="p-card-foot">
						<Button size="sm" variant="primary" type="submit" disabled={!draft.title.trim()}>{draft.id ? "Save" : "Add"}</Button>
						<Button size="sm" variant="ghost" onclick={() => (draft = null)}>Cancel</Button>
						{#if draft.id}<Button size="sm" variant="danger-ghost" onclick={async () => (await cal?.remove(draft!.id!), (draft = null))}>Delete</Button>{/if}
					</div>
				</form>
				{#if entryLinked && draft.id && entryLinked.key === `calendar-entry:${draft.id}`}
					<EntityLinkedPanel state={entryLinked} title={draft.title || "Untitled"} canEdit={session.canEdit} me={session.user.id} onopen={openLinked} class="p-card cal-card" />
				{/if}
			{/if}

			{#if open}
				<div class="p-card cal-card" data-calendar-open>
					<div class="p-card-head"><h2 class="p-h3 p-ell">{open.title}</h2><IconButton label="Close" size={24} onclick={() => (open = null)}><Icon name="x" size={14} /></IconButton></div>
					<div class="p-card-body">
						<p class="p-c2 cal-note">On {open.owner.name}'s calendar, {dayLabel(localDay(open.startsAt))}{open.allDay ? "" : ` · ${time(open.startsAt)}–${time(open.endsAt)}`}</p>
						{#if open.notes}<p class="cal-notes">{open.notes}</p>{/if}
					</div>
				</div>
				{#if entryLinked && entryLinked.key === `calendar-entry:${open.id}`}
					<EntityLinkedPanel state={entryLinked} title={open.title} canEdit={session.canEdit} me={session.user.id} onopen={openLinked} class="p-card cal-card" />
				{/if}
			{/if}

			{#if !cal?.loaded}
				{#if cal?.error}
					<EmptyState size="page" icon="calendar" title="No calendar to show">Try again in a moment.</EmptyState>
				{:else}
					<div class="cal-loading" aria-busy="true"><Skeleton width={240} /><Skeleton width={320} /></div>
				{/if}
			{:else if cal.view === "week"}
				<div class="cal-week" data-calendar-week>
					{#each days as day (day)}
						{@const entries = entriesOn(cal.entries, day)}
						{@const dates = datesOn(cal.dates, day)}
						<section class="cal-day" class:is-today={day === now} data-calendar-day={day}>
							<button type="button" class="cal-day-head" onclick={() => (draft = blank(day))} title="New entry on {dayLabel(day)}">{dayLabel(day)}</button>
							{#each dates as d (`${d.kind}:${d.ref}:${d.label}`)}{@render dateRow(d)}{/each}
							{#each entries as entry (entry.id)}{@render entryRow(entry)}{/each}
							{#if !entries.length && !dates.length}<span class="p-c3 cal-nothing">Nothing</span>{/if}
						</section>
					{/each}
				</div>
			{:else}
				<div class="cal-month" role="grid" aria-label={title} data-calendar-month>
					<div class="cal-row" role="row">
						{#each DOW as name (name)}<div class="cal-dow" role="columnheader">{name}</div>{/each}
					</div>
					{#each weeks as week (week[0]!.day)}
						<div class="cal-row" role="row">
							{#each week as c (c.day)}
								<button type="button" role="gridcell" class="cal-cell" class:is-out={!c.inMonth} class:is-today={c.isToday} onclick={() => cal && ((cal.day = c.day), cal.show("week"))} aria-label="{dayLabel(c.day)}, {c.total} {c.total === 1 ? 'thing' : 'things'}" data-calendar-day={c.day}>
									<span class="cal-num">{c.date}</span>
									<span class="cal-dots" aria-hidden="true">{#each Array.from({ length: Math.min(c.total, 4) }, (_, i) => i) as i (i)}<span class="cal-dot"></span>{/each}</span>
									<span class="cal-lines">
										{#each c.dates as d (`${d.kind}:${d.ref}:${d.label}`)}<span class="cal-chip {d.kind}"><Icon name={KIND[d.kind].icon} size={11} class="p-i" /><span class="p-ell">{d.label}</span></span>{/each}
										{#each c.entries as entry (entry.id)}<span class="cal-chip entry" class:theirs={!entry.mine}><span class="cal-dot"></span><span class="p-ell">{entry.title}</span></span>{/each}
										{#if c.more > 0}<span class="p-c3 cal-more">+{c.more} more</span>{/if}
									</span>
								</button>
							{/each}
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</PageShell>
</div>

<style>
	.cal-page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	/* Pane's `.p-main` names its shell grid area; here it is the only column. */
	.cal-page > :global(.p-main) {
		grid-area: auto;
	}
	.cal-page :global(.p-main-actions) {
		flex-wrap: wrap;
	}
	.cal-body {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		min-height: 0;
	}
	.cal-body > :global(.cal-card) {
		max-width: 760px;
	}
	.cal-form {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.cal-when {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--s3);
	}
	.cal-note {
		margin: 0;
		font-size: var(--text-sm);
	}
	.cal-notes {
		margin: var(--s2) 0 0;
		white-space: pre-wrap;
		font-size: var(--text-sm);
	}
	.cal-loading {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}

	/* ── Lines inside a day ─────────────────────────────────────────── */
	.cal-line {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: var(--s1);
		padding: 2px var(--s1);
		border: 0;
		border-radius: var(--r-1);
		background: none;
		color: var(--text);
		font: inherit;
		font-size: var(--text-sm);
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}
	.cal-line:hover {
		background: var(--hover);
	}
	.cal-line.milestone :global(.p-i) {
		color: var(--accent-text);
	}
	.cal-line.due :global(.p-i) {
		color: var(--warning-text);
	}
	.cal-line.mention :global(.p-i) {
		color: var(--text-3);
	}
	.cal-line.private {
		font-style: italic;
	}
	.cal-dot {
		flex: none;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
	}
	.theirs .cal-dot,
	.cal-chip.theirs .cal-dot {
		background: var(--text-3);
	}

	/* ── Week: seven columns, a list of days on a phone ─────────────── */
	.cal-week {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: var(--s2);
	}
	.cal-day {
		display: flex;
		min-height: 160px;
		flex-direction: column;
		gap: 2px;
		padding: var(--s2);
		border: 1px solid var(--line);
		border-radius: var(--r-2);
		background: var(--panel);
	}
	.cal-day.is-today {
		border-color: var(--accent);
	}
	.cal-day-head {
		padding: 2px var(--s1);
		border: 0;
		border-radius: var(--r-1);
		background: none;
		color: var(--text);
		font: inherit;
		font-size: var(--text-sm);
		font-weight: 600;
		text-align: left;
		cursor: pointer;
	}
	.cal-day-head:hover {
		background: var(--hover);
	}
	.is-today > .cal-day-head {
		color: var(--accent-text);
	}
	.cal-nothing {
		display: none;
		padding: 0 var(--s1);
		font-size: var(--text-sm);
	}

	/* ── Month: whole weeks, Monday first ───────────────────────────── */
	.cal-month {
		display: flex;
		flex-direction: column;
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--r-2);
		background: var(--line);
		gap: 1px;
	}
	.cal-row {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 1px;
	}
	.cal-dow {
		padding: var(--s1);
		background: var(--panel);
		color: var(--text-2);
		font-size: var(--text-xs);
		font-weight: 500;
		text-align: center;
	}
	.cal-cell {
		display: flex;
		min-width: 0;
		min-height: 104px;
		flex-direction: column;
		gap: 2px;
		padding: var(--s1);
		border: 0;
		background: var(--panel);
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.cal-cell:hover {
		background: var(--hover);
	}
	.cal-cell.is-out {
		color: var(--text-3);
	}
	.cal-cell.is-out .cal-lines {
		opacity: 0.6;
	}
	.cal-num {
		display: inline-grid;
		width: 22px;
		height: 22px;
		place-items: center;
		border-radius: 50%;
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
	}
	.is-today .cal-num {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}
	.cal-lines {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 2px;
	}
	.cal-chip {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: var(--s1);
		padding: 0 var(--s1);
		border-radius: var(--r-1);
		font-size: var(--text-xs);
	}
	.cal-chip.milestone {
		background: var(--accent-soft);
		color: var(--accent-text);
	}
	.cal-chip.due {
		background: var(--hover);
	}
	.cal-chip.mention {
		color: var(--text-2);
	}
	.cal-more {
		padding: 0 var(--s1);
		font-size: var(--text-xs);
	}
	.cal-dots {
		display: none;
		flex-wrap: wrap;
		gap: 2px;
	}

	@media (max-width: 767px) {
		.cal-week {
			grid-template-columns: minmax(0, 1fr);
		}
		.cal-day {
			min-height: 0;
		}
		.cal-day-head,
		.cal-line {
			min-height: 40px;
		}
		.cal-nothing {
			display: block;
		}
		.cal-cell {
			min-height: 48px;
			align-items: center;
		}
		.cal-lines {
			display: none;
		}
		.cal-dots {
			display: flex;
		}
	}
</style>
