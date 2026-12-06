<script lang="ts">
	/*
	 * Calendar: my entries and the ones shared with the workspace, with cycle key dates, the due dates of my tasks and
	 * the days docs and messages mention — none of those stored as entries. Day, week and month; "Mine" and "Workspace"
	 * filter. Day and week are an hour grid with an all-day lane; month is whole weeks. An entry opens beside the
	 * calendar (over it in a narrow pane): mine to edit, others' to read, each with its Linked panel. With nothing open,
	 * a wide pane shows the picked day's agenda there. In a narrow pane the week is a list of days and the month a grid
	 * of dots. Keys: ← → step, T today, D W M the view, N a new entry, Escape closes what is open beside.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
	import { Button, Icon, IconButton, Segmented, Spinner, TextArea, TextField, Toggle, cx } from "@yard/shared/ui";
	import { CalendarState, dayLabel, localDay, monthGrid, nextSlot, weekDays, type CalendarScope, type CalendarView } from "#lib/calendar/calendar.svelte.ts";
	import CalendarAgenda from "#lib/calendar/CalendarAgenda.svelte";
	import { entryTime } from "#lib/calendar/CalendarChip.svelte";
	import CalendarMonth from "#lib/calendar/CalendarMonth.svelte";
	import CalendarTimeGrid from "#lib/calendar/CalendarTimeGrid.svelte";
	import { api, unwrap } from "#lib/api.ts";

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

	// The view and filter last picked, per browser.
	const KEPT = "yard.calendar";
	const VIEW_SET = new Set<string>(["day", "week", "month"]);
	const SCOPE_SET = new Set<string>(["all", "mine", "workspace"]);
	function kept(): { view?: CalendarView; scope?: CalendarScope } {
		try {
			const saved = JSON.parse(localStorage.getItem(KEPT) ?? "{}") as { view?: string; scope?: string };
			return { view: VIEW_SET.has(saved.view ?? "") ? (saved.view as CalendarView) : undefined, scope: SCOPE_SET.has(saved.scope ?? "") ? (saved.scope as CalendarScope) : undefined };
		} catch {
			return {};
		}
	}
	function keep() {
		try {
			if (cal) localStorage.setItem(KEPT, JSON.stringify({ view: cal.view, scope: cal.scope }));
		} catch {
			/* storage off: the calendar opens on the week next time */
		}
	}

	$effect(() => {
		if (!cal) return;
		const day = page.url.searchParams.get("day");
		const view = page.url.searchParams.get("view");
		const ref = page.url.searchParams.get("ref");
		untrack(() => {
			const saved = kept();
			if (saved.view) cal.view = saved.view;
			if (saved.scope) cal.scope = saved.scope;
			if (view && VIEW_SET.has(view)) cal.view = view as CalendarView;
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

	// Today and now move on while the page is open: the line on the grid follows the clock.
	let clock = $state(new Date());
	$effect(() => {
		const timer = setInterval(() => (clock = new Date()), 60_000);
		return () => clearInterval(timer);
	});
	const now = $derived(localDay(clock.toISOString()));
	const nowMinutes = $derived(clock.getHours() * 60 + clock.getMinutes());

	const days = $derived(cal ? (cal.view === "day" ? [cal.day] : weekDays(cal.day)) : []);
	const hrefOf = (d: CalendarDate) => resultHref({ ref: d.ref }, base);
	const UNIT: Record<CalendarView, string> = { day: "day", week: "week", month: "month" };

	// ── An entry: new on a day, or one opened beside ─────────────────────
	type Draft = { id: string | null; title: string; notes: string; day: string; start: string; end: string; allDay: boolean; shared: boolean };
	let draft = $state<Draft | null>(null);
	let open = $state<CalendarEntryDto | null>(null);
	let confirmDelete = $state(false);
	const selected = $derived(draft?.id ?? open?.id ?? null);
	function add(day: string, start?: string, end?: string) {
		const slot = start && end ? { start, end } : nextSlot(day);
		open = null;
		confirmDelete = false;
		draft = { id: null, title: "", notes: "", day, start: slot.start, end: slot.end, allDay: false, shared: false };
	}
	function edit(entry: CalendarEntryDto) {
		confirmDelete = false;
		if (!entry.mine) {
			open = entry;
			draft = null;
			return;
		}
		open = null;
		const pad = (iso: string) => new Date(iso).toTimeString().slice(0, 5);
		draft = { id: entry.id, title: entry.title, notes: entry.notes ?? "", day: localDay(entry.startsAt), start: pad(entry.startsAt), end: pad(entry.endsAt), allDay: entry.allDay, shared: entry.visibility === "workspace" };
	}
	function close() {
		draft = null;
		open = null;
		confirmDelete = false;
	}
	const endsFirst = $derived(Boolean(draft && !draft.allDay && draft.end <= draft.start));
	let saving = $state(false);
	async function save() {
		if (!cal || !draft?.title.trim() || endsFirst || saving) return;
		const at = (hm: string) => new Date(`${draft!.day}T${hm}:00`).toISOString();
		const body = { title: draft.title.trim(), notes: draft.notes.trim() || null, startsAt: at(draft.allDay ? "00:00" : draft.start), endsAt: at(draft.allDay ? "23:59" : draft.end), allDay: draft.allDay, visibility: draft.shared ? ("workspace" as const) : ("private" as const) };
		saving = true;
		const done = draft.id ? await cal.update(draft.id, body) : await cal.create(body);
		saving = false;
		if (!done) return;
		if (!draft.id) session.toast(`Added to ${dayLabel(draft.day)}`);
		if (draft.day < cal.range.from || draft.day > cal.range.to) cal.select(draft.day);
		draft = null;
	}
	async function remove() {
		if (!cal || !draft?.id) return;
		if (await cal.remove(draft.id)) close();
	}

	// ── The open entry's Linked panel: its links, attachments and comments ──
	const entryTitle = $derived(draft?.id ? draft.title : (open?.title ?? ""));
	let entryLinked = $state<EntityLinked | null>(null);
	$effect(() => {
		const id = selected;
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

	function openDay(day: string) {
		if (!cal) return;
		cal.day = day;
		cal.show("day");
		keep();
	}
	function show(view: CalendarView, scope?: CalendarScope) {
		cal?.show(view, scope);
		keep();
	}

	// ── Keys, while nothing is being typed and no dialog is up ──────────
	let root = $state<HTMLElement | null>(null);
	/** The pane's width: a week of seven columns needs `WIDE` (the `@3xl` the layout switches at). */
	let width = $state(0);
	const WIDE = 768;
	/** Room for the picked day beside the month (the `@6xl` the panel docks at). */
	const SIDE = 1152;
	function onkeydown(event: KeyboardEvent) {
		if (!cal || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest("input, textarea, select, [contenteditable], [role='dialog'], [role='menu'], [role='listbox']")) return;
		if (target && target !== document.body && !root?.contains(target)) return;
		if (document.querySelector("[role='dialog'][aria-modal='true']")) return;
		const act: Record<string, () => void> = {
			ArrowLeft: () => cal.go(-1),
			ArrowRight: () => cal.go(1),
			t: () => cal.go(0),
			d: () => show("day"),
			w: () => show("week"),
			m: () => show("month"),
			n: () => add(cal.day),
			Escape: () => (draft || open ? close() : undefined),
		};
		const run = act[event.key.length === 1 ? event.key.toLowerCase() : event.key];
		if (!run || (event.key === "Escape" && !draft && !open)) return;
		event.preventDefault();
		run();
	}

	const SCOPES: { value: CalendarScope; label: string; title: string }[] = [
		{ value: "all", label: "All", title: "Mine, shared and the plan's dates" },
		{ value: "mine", label: "Mine", title: "My entries and my due dates" },
		{ value: "workspace", label: "Workspace", title: "Shared entries and the plan's dates" },
	];
	const VIEWS: { value: CalendarView; label: string; hint: string }[] = [
		{ value: "day", label: "Day", hint: "D" },
		{ value: "week", label: "Week", hint: "W" },
		{ value: "month", label: "Month", hint: "M" },
	];
	const field = "h-8 w-full rounded-control border border-line-strong bg-bg px-2 text-small text-fg";
</script>

<svelte:window {onkeydown} />

<div class="@container flex h-full min-h-0 flex-col" bind:this={root} bind:clientWidth={width} data-calendar>
	<!-- One bar: where you are on the left, what you see on the right. -->
	<div class="flex flex-none flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-bg px-6 py-3 @max-3xl:px-3 @max-3xl:py-2" data-page-header="bar" data-calendar-bar>
		<div class="flex min-w-0 items-center gap-1">
			<Button size="sm" variant="secondary" onclick={() => cal?.go(0)} title="Go to today (T)">Today</Button>
			<IconButton label={`Previous ${UNIT[cal?.view ?? "week"]} (←)`} size={32} onclick={() => cal?.go(-1)}><Icon name="chevron-left" size={16} /></IconButton>
			<IconButton label={`Next ${UNIT[cal?.view ?? "week"]} (→)`} size={32} onclick={() => cal?.go(1)}><Icon name="chevron-right" size={16} /></IconButton>
			<h1 class="m-0 ml-1 truncate text-h3 font-bold @max-xl:text-body" aria-live="polite" data-calendar-title>{cal?.title ?? "Calendar"}</h1>
		</div>
		<div class="ml-auto flex flex-wrap items-center gap-2 @max-xl:ml-0 @max-xl:w-full">
			<Segmented label="View" items={VIEWS} value={cal?.view ?? "week"} onchange={(v) => show(v as CalendarView)} />
			<Segmented label="Show" items={SCOPES} value={cal?.scope ?? "all"} onchange={(v) => cal && show(cal.view, v as CalendarScope)} />
			<Button size="sm" onclick={() => cal && add(cal.day)} title="New entry (N)" data-calendar-new><Icon name="plus" size={14} />Entry</Button>
		</div>
	</div>

	{#if cal?.error}<p class="m-0 border-b border-line bg-danger-bg px-6 py-2 text-small text-danger-text @max-3xl:px-3" role="alert">{cal.error}</p>{/if}

	<div class="relative flex min-h-0 flex-1">
		<div class="flex min-w-0 flex-1 flex-col">
			{#if !cal?.loaded}
				<p class="m-0 flex items-center gap-2 p-6 text-small text-fg-muted" aria-busy="true"><Spinner size={14} />Loading the calendar…</p>
			{:else if cal.view === "month"}
				<!-- With the picked day's agenda beside, a day of the month picks it; without, it opens the day. -->
				<CalendarMonth weeks={monthGrid(cal.day)} month={cal.day.slice(0, 7)} today={now} day={width >= SIDE ? cal.day : null} entries={cal.entries} dates={cal.dates} {selected} {hrefOf} onpick={edit} onadd={(day) => add(day)} onday={(day) => (width >= SIDE ? cal.select(day) : openDay(day))} />
			{:else}
				<!-- A week of seven columns needs room: in a narrow pane it is a list of days. -->
				{#if cal.view === "week" && width < WIDE}
					<div class="min-h-0 flex-1 overflow-auto px-3" data-calendar-week="list">
						<CalendarAgenda {days} today={now} entries={cal.entries} dates={cal.dates} {selected} {hrefOf} onpick={edit} onadd={(day) => add(day)} onday={openDay} />
					</div>
				{:else}
					<div class="flex min-h-0 flex-1 flex-col" data-calendar-week={cal.view === "week" ? "grid" : undefined} data-calendar-day-view={cal.view === "day" ? "" : undefined}>
						<CalendarTimeGrid {days} today={now} {nowMinutes} entries={cal.entries} dates={cal.dates} {selected} {hrefOf} onpick={edit} onadd={add} onday={openDay} />
					</div>
				{/if}
			{/if}
		</div>

		{#if draft || open}
			<!-- Beside the calendar in a wide pane, over it in a narrow one. -->
			<aside class="absolute inset-0 z-30 flex flex-col overflow-auto border-line bg-bg @3xl:left-auto @3xl:w-96 @3xl:border-l @3xl:shadow-lg @6xl:static @6xl:shadow-none" aria-label={draft ? (draft.id ? "Edit entry" : "New entry") : "Entry"} data-calendar-panel>
				<div class="flex items-center gap-2 border-b border-line px-4 py-2">
					<h2 class="m-0 flex-1 truncate text-body font-semibold">{draft ? (draft.id ? "Edit entry" : "New entry") : open?.title}</h2>
					<IconButton label="Close (Escape)" size={32} onclick={close}><Icon name="close" size={16} /></IconButton>
				</div>
				{#if draft}
					<form class="flex flex-col gap-3 p-4" onsubmit={(event) => (event.preventDefault(), save())} data-calendar-form>
						<TextField label="Title" value={draft.title} oninput={(v) => (draft!.title = v)} onenter={save} placeholder="Design review" autofocus />
						<label class="flex flex-col gap-1 text-small text-fg-muted">Day<input type="date" class={field} bind:value={draft.day} required /></label>
						<div class="flex items-center justify-between gap-2 text-small">
							<span>All day</span>
							<Toggle label="All day" checked={draft.allDay} onchange={(v) => (draft!.allDay = v)} />
						</div>
						{#if !draft.allDay}
							<div class="grid grid-cols-2 gap-2">
								<label class="flex flex-col gap-1 text-small text-fg-muted">From<input type="time" class={field} bind:value={draft.start} /></label>
								<label class="flex flex-col gap-1 text-small text-fg-muted">To<input type="time" class={cx(field, endsFirst && "border-danger")} bind:value={draft.end} aria-invalid={endsFirst} /></label>
							</div>
							{#if endsFirst}<p class="m-0 text-small text-danger-text" role="alert">It ends before it starts: pick a later end.</p>{/if}
						{/if}
						<div class="flex flex-col gap-1 rounded-panel border border-line p-3">
							<div class="flex items-center justify-between gap-2 text-small">
								<span>Share with workspace</span>
								<Toggle label="Share with workspace" checked={draft.shared} onchange={(v) => (draft!.shared = v)} />
							</div>
							<p class="m-0 flex items-center gap-1.5 text-small text-fg-muted"><Icon name={draft.shared ? "users" : "lock"} size={12} />{draft.shared ? "Everyone in the workspace sees this entry." : "Only you see this entry."}</p>
						</div>
						<TextArea label="Notes" value={draft.notes} oninput={(v) => (draft!.notes = v)} placeholder="Mention a doc, task or project with [[…]] and it links back here" />
						<div class="flex flex-wrap items-center gap-2">
							<Button size="sm" type="submit" disabled={!draft.title.trim() || endsFirst} loading={saving}>{draft.id ? "Save" : "Add"}</Button>
							<Button size="sm" variant="ghost" onclick={close}>Cancel</Button>
							{#if draft.id}
								<span class="ml-auto flex items-center gap-2">
									{#if confirmDelete}
										<span class="text-small text-fg-muted">Delete it?</span>
										<Button size="sm" variant="danger" onclick={remove} data-calendar-delete>Delete</Button>
										<Button size="sm" variant="ghost" onclick={() => (confirmDelete = false)}>Keep</Button>
									{:else}
										<Button size="sm" variant="ghost" onclick={() => (confirmDelete = true)}><Icon name="trash" size={14} />Delete</Button>
									{/if}
								</span>
							{/if}
						</div>
					</form>
					{#if entryLinked && draft.id && entryLinked.key === `calendar-entry:${draft.id}`}
						<EntityLinkedPanel state={entryLinked} title={draft.title || "Untitled"} canEdit={session.canEdit} me={session.user.id} onopen={openLinked} class="border-t border-line" />
					{/if}
				{:else if open}
					<div class="flex flex-col gap-2 p-4" data-calendar-open>
						<p class="m-0 flex items-center gap-1.5 text-small"><Icon name="clock" size={14} class="text-fg-muted" />{dayLabel(localDay(open.startsAt))}{open.allDay ? " · All day" : ` · ${entryTime(open.startsAt)}–${entryTime(open.endsAt)}`}</p>
						<p class="m-0 flex items-center gap-1.5 text-small text-fg-muted"><Icon name="user" size={14} />On {open.owner.name}'s calendar, shared with the workspace</p>
						{#if open.notes}<p class="m-0 whitespace-pre-wrap text-small">{open.notes}</p>{/if}
					</div>
					{#if entryLinked && entryLinked.key === `calendar-entry:${open.id}`}
						<EntityLinkedPanel state={entryLinked} title={open.title} canEdit={session.canEdit} me={session.user.id} onopen={openLinked} class="border-t border-line" />
					{/if}
				{/if}
			</aside>
		{:else if cal?.loaded && cal.view === "month" && width >= SIDE}
			<!-- Nothing open: the picked day of the month, beside it, where there is room. -->
			<aside class="flex w-80 flex-none flex-col overflow-auto border-l border-line px-4" aria-label="The picked day" data-calendar-side>
				<CalendarAgenda days={[cal.day]} today={now} entries={cal.entries} dates={cal.dates} {hrefOf} onpick={edit} onadd={(day) => add(day)} onday={openDay} />
				<ul class="m-0 mt-auto flex list-none flex-col gap-1 border-t border-line p-0 py-3 text-small text-fg-muted" aria-label="What the calendar shows">
					<li class="flex items-center gap-2"><span class="h-3 w-1 rounded-full bg-accent-text"></span>My entries</li>
					<li class="flex items-center gap-2"><span class="h-3 w-1 rounded-full bg-fg-muted"></span>Shared by others</li>
					<li class="flex items-center gap-2"><Icon name="lock" size={12} />Only you see it</li>
					<li class="flex items-center gap-2"><Icon name="target" size={12} class="text-accent-text" />Key dates of the plan</li>
					<li class="flex items-center gap-2"><Icon name="check" size={12} class="text-warn-text" />My tasks due</li>
					<li class="flex items-center gap-2"><Icon name="file-text" size={12} />Docs and messages that mention the day</li>
				</ul>
			</aside>
		{/if}
	</div>
</div>
