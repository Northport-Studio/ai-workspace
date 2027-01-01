<script lang="ts">
	/*
	 * Calendar (core, spec D5): my entries and the ones shared with the project, with cycle key dates, the due dates
	 * of my items and the days docs and messages mention — none of those stored as entries. Day, week and month views;
	 * "Mine" and "Shared" filter. An entry is private until "Share with the project"; its notes take mentions, which
	 * link back.
	 *
	 * Narrow (under 900px: a phone, a tablet): the controls move to a bar under the title, the week is a list of days,
	 * the month a grid of dots with the picked day's agenda under it, and the entry form opens in a sheet. Stateless:
	 * the route hands it `CalendarState` and `CalendarEditor`.
	 */
	import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
	import { entityHref } from "@yard/shared/entity";
	import { Alert, BottomSheet, Button, Checkbox, EmptyState, Icon, IconButton, PageShell, Segmented, Select, Skeleton, TextArea, TextField } from "@yard/shared/ui";
	import type { LinkedRow } from "@yard/shared/ui";
	import EntityLinkedPanel from "#lib/links/EntityLinkedPanel.svelte";
	import type { EntityLinked } from "#lib/links/entity-linked.svelte.ts";
	import { dayLabel, datesOn, entriesOn, localDay, monthCells, viewTitle, weekDays, type CalendarEditor, type CalendarScope, type CalendarState, type CalendarView } from "./calendar.svelte.ts";

	interface Props {
		cal: CalendarState;
		editor: CalendarEditor;
		/** Today, `YYYY-MM-DD`. */
		now: string;
		/** Where entity links start: the project's address. */
		base: string;
		/** A phone or a tablet: the narrow layout above. */
		narrow: boolean;
		canEdit: boolean;
		me: string;
		/** The open entry's Linked panel, once it is read. */
		linked: EntityLinked | null;
		onopenlinked: (row: LinkedRow) => void;
	}

	let { cal, editor, now, base, narrow, canEdit, me, linked, onopenlinked }: Props = $props();

	const days = $derived(weekDays(cal.day));
	const weeks = $derived(monthCells(cal.day, now, cal.entries, cal.dates, 3));
	const title = $derived(viewTitle(cal.view, cal.day));
	const draft = $derived(editor.draft);
	const open = $derived(editor.open);
	const linkedHere = $derived(linked && editor.entryId && linked.key === `calendar-entry:${editor.entryId}` ? linked : null);

	const KIND: Record<CalendarDate["kind"], { icon: "target" | "check" | "file-text"; label: string }> = {
		milestone: { icon: "target", label: "Key date" },
		due: { icon: "check", label: "Due" },
		mention: { icon: "file-text", label: "Mentioned" },
	};
	const dateText = (d: CalendarDate) => (d.kind === "milestone" ? `${d.label} · ${d.detail}` : d.kind === "due" ? `${d.detail} ${d.label}` : d.label);
	const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

	const SCOPES: { value: CalendarScope; label: string }[] = [
		{ value: "all", label: "All" },
		{ value: "mine", label: "Mine" },
		{ value: "workspace", label: "Shared" },
	];
	const VIEWS: { value: CalendarView; label: string }[] = [
		{ value: "day", label: "Day" },
		{ value: "week", label: "Week" },
		{ value: "month", label: "Month" },
	];
	const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

	/** A month cell: wide, it opens that week; narrow, the day's agenda shows under the grid. */
	const pickCell = (day: string) => (narrow ? (cal.day = day) : cal.pick(day, "week"));
</script>

{#snippet dateRow(d: CalendarDate)}
	<a href={entityHref(d.ref, base)} class="cal-line {d.kind}" title={d.detail ? `${KIND[d.kind].label}: ${d.detail}` : KIND[d.kind].label} data-calendar-date={d.kind}>
		<Icon name={KIND[d.kind].icon} size={12} class="p-i" />
		<span class="p-ell">{dateText(d)}</span>
	</a>
{/snippet}

{#snippet entryRow(entry: CalendarEntryDto)}
	<button type="button" class="cal-line entry" class:private={entry.visibility === "private"} class:theirs={!entry.mine} onclick={() => editor.edit(entry)} data-calendar-entry={entry.id}>
		<span class="cal-dot" aria-hidden="true"></span>
		<span class="p-ell">{entry.allDay ? "" : `${time(entry.startsAt)} `}{entry.title}{entry.mine ? "" : ` · ${entry.owner.name}`}</span>
	</button>
{/snippet}

{#snippet agenda(day: string)}
	{@const entries = entriesOn(cal.entries, day)}
	{@const dates = datesOn(cal.dates, day)}
	<section class="cal-agenda" class:is-today={day === now} data-calendar-agenda={day}>
		<div class="cal-agenda-head">
			<h2 class="p-h3">{dayLabel(day)}{day === now ? " · Today" : ""}</h2>
			{#if canEdit && !narrow}<Button size="sm" variant="ghost" onclick={() => editor.add(day)}><Icon name="plus" size={14} />Entry</Button>{/if}
		</div>
		{#if dates.length}
			<div class="cal-agenda-group" data-calendar-dates>
				{#each dates as d (`${d.kind}:${d.ref}:${d.label}`)}{@render dateRow(d)}{/each}
			</div>
		{/if}
		{#each entries as entry (entry.id)}
			<button type="button" class="cal-agenda-entry" class:theirs={!entry.mine} onclick={() => editor.edit(entry)} data-calendar-entry={entry.id}>
				<span class="cal-agenda-time p-c2">{entry.allDay ? "All day" : `${time(entry.startsAt)}–${time(entry.endsAt)}`}</span>
				<span class="cal-agenda-title p-ell">{entry.title}</span>
				<span class="p-c3 p-ell cal-agenda-who">{entry.mine ? (entry.visibility === "workspace" ? "Shared" : "Only you") : entry.owner.name}</span>
			</button>
		{/each}
		{#if !entries.length && !dates.length}<p class="p-c3 cal-empty-day">Nothing on this day.</p>{/if}
	</section>
{/snippet}

{#snippet nav()}
	<IconButton label="Previous" size={narrow ? 36 : 28} onclick={() => cal.go(-1)}><Icon name="chevron-left" size={14} /></IconButton>
	<Button size="sm" variant="ghost" onclick={() => cal.go(0)}>Today</Button>
	<IconButton label="Next" size={narrow ? 36 : 28} onclick={() => cal.go(1)}><Icon name="chevron-right" size={14} /></IconButton>
{/snippet}

{#snippet form()}
	{#if draft}
		<form class="cal-form" onsubmit={(event) => (event.preventDefault(), void editor.save())} data-calendar-form>
			<TextField label="Title" value={draft.title} oninput={(v) => editor.set({ title: v })} onenter={() => void editor.save()} />
			<div class="cal-when">
				<div class="p-field cal-when-day">
					<label class="p-field-label" for="cal-day">Day</label>
					<label class="p-input sm"><input id="cal-day" type="date" value={draft.day} oninput={(e) => editor.set({ day: e.currentTarget.value })} /></label>
				</div>
				{#if !draft.allDay}
					<div class="p-field">
						<label class="p-field-label" for="cal-from">From</label>
						<label class="p-input sm"><input id="cal-from" type="time" value={draft.start} oninput={(e) => editor.set({ start: e.currentTarget.value })} /></label>
					</div>
					<div class="p-field">
						<label class="p-field-label" for="cal-to">To</label>
						<label class="p-input sm"><input id="cal-to" type="time" value={draft.end} oninput={(e) => editor.set({ end: e.currentTarget.value })} /></label>
					</div>
				{/if}
			</div>
			<div class="cal-checks">
				<Checkbox label="All day" checked={draft.allDay} onchange={(v) => editor.set({ allDay: v })} />
				<Checkbox label="Share with the project" checked={draft.shared} onchange={(v) => editor.set({ shared: v })} />
			</div>
			<TextArea label="Notes" value={draft.notes} oninput={(v) => editor.set({ notes: v })} placeholder="Mention a doc, item or project with [[…]] and it links back here" />
			<p class="p-c2 cal-note">{draft.shared ? "Everyone in the project sees this entry." : "Only you see this entry."}</p>
			<div class="cal-form-foot">
				<Button size="sm" variant="primary" type="submit" disabled={!draft.title.trim() || editor.saving}>{draft.id ? "Save" : "Add"}</Button>
				<Button size="sm" variant="ghost" onclick={() => editor.close()}>Cancel</Button>
				{#if draft.id}<Button size="sm" variant="danger-ghost" onclick={() => void editor.remove()}>Delete</Button>{/if}
			</div>
		</form>
		{#if linkedHere && draft.id}<EntityLinkedPanel state={linkedHere} title={draft.title || "Untitled"} {canEdit} {me} onopen={onopenlinked} class="p-card cal-card" />{/if}
	{:else if open}
		<div class="cal-open" data-calendar-open>
			<p class="p-c2 cal-note">On {open.owner.name}'s calendar, {dayLabel(localDay(open.startsAt))}{open.allDay ? "" : ` · ${time(open.startsAt)}–${time(open.endsAt)}`}</p>
			{#if open.notes}<p class="cal-notes">{open.notes}</p>{/if}
		</div>
		{#if linkedHere}<EntityLinkedPanel state={linkedHere} title={open.title} {canEdit} {me} onopen={onopenlinked} class="p-card cal-card" />{/if}
	{/if}
{/snippet}

<div class="cal-page" class:is-narrow={narrow} data-calendar>
	<PageShell {title}>
		{#snippet actions()}
			{#if narrow}
				{#if canEdit}<Button size="sm" variant="primary" onclick={() => editor.add(cal.day)} data-calendar-new><Icon name="plus" size={14} />Entry</Button>{/if}
			{:else}
				{@render nav()}
				<Segmented size="sm" label="View" items={VIEWS} value={cal.view} onchange={(v) => cal.show(v as CalendarView)} />
				<Segmented size="sm" label="Show" items={SCOPES} value={cal.scope} onchange={(v) => cal.show(cal.view, v as CalendarScope)} />
				{#if canEdit}<Button size="sm" variant="primary" onclick={() => editor.add(cal.day)} data-calendar-new><Icon name="plus" size={14} />Entry</Button>{/if}
			{/if}
		{/snippet}
		{#snippet bar()}
			{#if narrow}
				<div class="cal-bar" data-calendar-bar>
					<div class="cal-bar-nav">{@render nav()}</div>
					<Segmented size="sm" label="View" items={VIEWS} value={cal.view} onchange={(v) => cal.show(v as CalendarView)} />
					<Select size="sm" label="Show" hideLabel value={cal.scope} options={SCOPES} onchange={(v) => cal.show(cal.view, v as CalendarScope)} />
				</div>
			{/if}
		{/snippet}

		<div class="cal-body">
			{#if cal.error}<Alert tone="danger" title="The calendar could not do that">{cal.error}</Alert>{/if}

			{#if !narrow && (draft || open)}
				<div class="p-card cal-card">
					<div class="p-card-head">
						<h2 class="p-h3 p-ell">{draft ? (draft.id ? "Edit entry" : "New entry") : open?.title}</h2>
						<IconButton label="Close" size={24} onclick={() => editor.close()}><Icon name="x" size={14} /></IconButton>
					</div>
					<div class="p-card-body">{@render form()}</div>
				</div>
			{/if}

			{#if !cal.loaded}
				{#if cal.error}
					<EmptyState size="page" icon="calendar" title="No calendar to show">Try again in a moment.</EmptyState>
				{:else}
					<div class="cal-loading" aria-busy="true"><Skeleton width={240} /><Skeleton width={320} /></div>
				{/if}
			{:else if cal.view === "day"}
				<div class="cal-day-view" data-calendar-day-view>{@render agenda(cal.day)}</div>
			{:else if cal.view === "week"}
				<div class="cal-week" data-calendar-week>
					{#each days as day (day)}
						{@const entries = entriesOn(cal.entries, day)}
						{@const dates = datesOn(cal.dates, day)}
						<section class="cal-day" class:is-today={day === now} data-calendar-day={day}>
							<button type="button" class="cal-day-head" onclick={() => (canEdit ? editor.add(day) : cal.pick(day, "day"))} title={canEdit ? `New entry on ${dayLabel(day)}` : dayLabel(day)}>{dayLabel(day)}</button>
							{#each dates as d (`${d.kind}:${d.ref}:${d.label}`)}{@render dateRow(d)}{/each}
							{#each entries as entry (entry.id)}{@render entryRow(entry)}{/each}
							{#if !entries.length && !dates.length}<span class="p-c3 cal-nothing">Nothing</span>{/if}
						</section>
					{/each}
				</div>
			{:else}
				<div class="cal-month" role="grid" aria-label={title} data-calendar-month>
					<div class="cal-row" role="row">
						{#each DOW as name (name)}<div class="cal-dow" role="columnheader">{narrow ? name.slice(0, 1) : name}</div>{/each}
					</div>
					{#each weeks as week (week[0]!.day)}
						<div class="cal-row" role="row">
							{#each week as c (c.day)}
								<button type="button" role="gridcell" class="cal-cell" class:is-out={!c.inMonth} class:is-today={c.isToday} class:is-picked={narrow && c.day === cal.day} aria-selected={narrow ? c.day === cal.day : undefined} onclick={() => pickCell(c.day)} aria-label="{dayLabel(c.day)}, {c.total} {c.total === 1 ? 'thing' : 'things'}" data-calendar-day={c.day}>
									<span class="cal-num">{c.date}</span>
									{#if narrow}
										<span class="cal-dots" aria-hidden="true">{#each Array.from({ length: Math.min(c.total, 3) }, (_, i) => i) as i (i)}<span class="cal-dot" class:key={c.keyDate && i === 0}></span>{/each}</span>
									{:else}
										<span class="cal-lines">
											{#each c.dates as d (`${d.kind}:${d.ref}:${d.label}`)}<span class="cal-chip {d.kind}"><Icon name={KIND[d.kind].icon} size={11} class="p-i" /><span class="p-ell">{d.label}</span></span>{/each}
											{#each c.entries as entry (entry.id)}<span class="cal-chip entry" class:theirs={!entry.mine}><span class="cal-dot"></span><span class="p-ell">{entry.title}</span></span>{/each}
											{#if c.more > 0}<span class="p-c3 cal-more">+{c.more} more</span>{/if}
										</span>
									{/if}
								</button>
							{/each}
						</div>
					{/each}
				</div>
				{#if narrow}{@render agenda(cal.day)}{/if}
			{/if}
		</div>
	</PageShell>
</div>

{#if narrow && (draft || open)}
	<BottomSheet label={draft ? (draft.id ? "Edit entry" : "New entry") : (open?.title ?? "Entry")} title={draft ? (draft.id ? "Edit entry" : "New entry") : open?.title} onclose={() => editor.close()} data-calendar-sheet>
		<div class="cal-sheet">{@render form()}</div>
	</BottomSheet>
{/if}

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
		min-width: 0;
	}
	.cal-page :global(.p-main-actions) {
		flex-wrap: wrap;
	}
	.cal-body {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: var(--s3);
		min-height: 0;
	}
	.cal-body > :global(.cal-card) {
		max-width: 760px;
	}
	.cal-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
		padding: 0 var(--s4) var(--s2);
	}
	.cal-bar-nav {
		display: flex;
		align-items: center;
		gap: var(--s1);
		margin-right: auto;
	}
	.cal-form {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.cal-when {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr);
		gap: var(--s2);
	}
	.cal-when :global(.p-input),
	.cal-when input {
		width: 100%;
		min-width: 0;
	}
	.cal-checks {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s3);
	}
	.cal-form-foot {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	.cal-sheet {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		padding: 0 var(--s4) var(--s2);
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
		background: var(--text-3);
	}
	.entry .cal-dot,
	.cal-chip.entry .cal-dot {
		background: var(--accent);
	}
	.theirs .cal-dot,
	.cal-chip.theirs .cal-dot {
		background: var(--text-3);
	}

	/* ── Day: the agenda of one day ─────────────────────────────────── */
	.cal-agenda {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r-2);
		background: var(--panel);
	}
	.cal-agenda.is-today {
		border-color: var(--accent);
	}
	.cal-agenda-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s2);
	}
	.cal-agenda-head h2 {
		margin: 0;
	}
	.cal-agenda-group {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding-bottom: var(--s1);
		border-bottom: 1px solid var(--line);
	}
	.cal-agenda-entry {
		display: grid;
		min-width: 0;
		min-height: 44px;
		grid-template-columns: 7.5em minmax(0, 1fr);
		align-items: center;
		column-gap: var(--s2);
		padding: var(--s1) var(--s2);
		border: 0;
		border-left: 3px solid var(--accent);
		border-radius: var(--r-1);
		background: none;
		color: var(--text);
		font: inherit;
		font-size: var(--text-sm);
		text-align: left;
		cursor: pointer;
	}
	.cal-agenda-entry.theirs {
		border-left-color: var(--text-3);
	}
	.cal-agenda-entry:hover {
		background: var(--hover);
	}
	.cal-agenda-time {
		font-variant-numeric: tabular-nums;
	}
	.cal-agenda-who {
		grid-column: 2;
		font-size: var(--text-sm);
	}
	.cal-empty-day {
		margin: 0;
		font-size: var(--text-sm);
	}

	/* ── Week: seven columns, a list of days when narrow ────────────── */
	.cal-week {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: var(--s2);
	}
	.cal-day {
		display: flex;
		min-width: 0;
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
		min-width: 0;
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
		font-size: var(--text-sm);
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
	.cal-cell.is-picked {
		background: var(--accent-soft);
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
		font-size: var(--text-sm);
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
		font-size: var(--text-sm);
	}
	.cal-dots {
		display: flex;
		min-height: 6px;
		gap: 2px;
	}
	.cal-dot.key {
		background: var(--accent);
	}

	/* ── Narrow: a phone or a tablet ────────────────────────────────── */
	.is-narrow .cal-week {
		grid-template-columns: minmax(0, 1fr);
	}
	.is-narrow .cal-day {
		min-height: 0;
	}
	.is-narrow .cal-day-head,
	.is-narrow .cal-line {
		min-height: 40px;
	}
	.is-narrow .cal-nothing {
		display: block;
	}
	.is-narrow .cal-cell {
		min-height: 48px;
		align-items: center;
		padding: var(--s1) 0;
	}
	@media (max-width: 420px) {
		.cal-when {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
		.cal-when-day {
			grid-column: 1 / -1;
		}
	}
</style>
