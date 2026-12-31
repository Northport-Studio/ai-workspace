<script lang="ts">
	/*
	 * Calendar (core, spec D5): `/[org]/[scope]/calendar` is one project's calendar (pick a project in the `all`
	 * scope). `?day=YYYY-MM-DD` brings a day into view; `?ref=calendar-entry:<id>` (search, a backlink) opens that
	 * entry on its day. Off in Settings › Features, the page says so and links there; the entries are kept. The page
	 * makes `CalendarState` and `CalendarEditor` and hands them to `CalendarPage`.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { untrack } from "svelte";
	import { entityHref } from "@yard/shared/entity";
	import { EmptyState, PageShell, type LinkedRow } from "@yard/shared/ui";
	import CalendarPage from "#lib/calendar/CalendarPage.svelte";
	import { CalendarEditor, CalendarState, today } from "#lib/calendar/calendar.svelte.ts";
	import FeatureOff from "#lib/features/FeatureOff.svelte";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { EntityLinked } from "#lib/links/entity-linked.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const shell = getShellState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const role = $derived(org.org?.role ?? "viewer");
	const canEdit = $derived(role !== "viewer" && role !== "guest");
	const me = $derived(auth.user?.id ?? "");
	const off = $derived(!!shell?.frame.featuresOff.has("calendar"));
	const settingsHref = $derived(scope === "all" ? `/${slug}/settings/features` : `/${slug}/${scope}/settings/features`);
	const base = $derived(project ? `/${slug}/w/${project.slug}` : `/${slug}`);

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});

	// One calendar per project; a phone opens on the day's agenda, a wider window on the week.
	const cal = $derived(project && me ? untrack(() => new CalendarState(project.id, me, viewport.phone ? "day" : "week")) : null);
	const editor = new CalendarEditor(() => cal);

	$effect(() => {
		const c = cal;
		if (!c || off) return;
		const day = page.url.searchParams.get("day");
		const ref = page.url.searchParams.get("ref");
		untrack(() => {
			editor.close();
			if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) c.day = day;
			if (ref?.startsWith("calendar-entry:")) void c.openRef(ref.slice("calendar-entry:".length)).then((entry) => entry && editor.edit(entry));
		});
		return c.start();
	});

	// The open entry's Linked panel: its links, attachments and comments.
	let linked = $state<EntityLinked | null>(null);
	$effect(() => {
		const id = editor.entryId;
		const c = cal;
		if (!id || !c) return;
		const state = new EntityLinked(c.projectId, `calendar-entry:${id}`, { label: () => editor.entryTitle, titles: (key) => c.entries.find((e) => key === `calendar-entry:${e.id}`)?.title, toast: (text) => toasts.show(text, "error") });
		linked = state;
		const stop = untrack(() => state.start());
		return () => {
			stop();
			if (linked === state) linked = null;
		};
	});

	/** Another entry opens here; anything else on its own page. */
	function openLinked(row: LinkedRow) {
		const entry = cal?.entries.find((e) => row.key === `calendar-entry:${e.id}`);
		if (entry) return editor.edit(entry);
		void goto(entityHref(row.key, base));
	}
</script>

{#if off}
	<PageShell title="Calendar"><FeatureOff feature="calendar" {settingsHref} icon="calendar" /></PageShell>
{:else if cal}
	<CalendarPage {cal} {editor} now={today()} {base} narrow={viewport.narrow} {canEdit} {me} {linked} onopenlinked={openLinked} />
{:else}
	<PageShell title="Calendar">
		<div data-calendar>
			{#if scopes.loaded && project === null}
				<EmptyState size="page" icon="calendar" title="Pick a project">A calendar belongs to a project: pick one in the scope menu to see its entries, cycle dates and due dates.</EmptyState>
			{:else if scopes.loaded}
				<EmptyState size="page" icon="calendar" title="No such project">There is no project called {scope} here.</EmptyState>
			{/if}
		</div>
	</PageShell>
{/if}
