<script lang="ts">
	/*
	 * Feedback: what people sent this workspace through its hosted form and the API, and (when an instance admin
	 * sends it here, under Admin, Feedback) through Yard's own Feedback button, and the follow-ups a project's report
	 * left open when the project was closed, each naming that project. The page opens on what people sent; where feedback
	 * comes from (the hosted form, the API) is under Settings. The page makes the inbox and answers what needs the
	 * workspace; `FeedbackInboxView` draws it.
	 */
	import { untrack } from "svelte";
	import { goto, replaceState } from "$app/navigation";
	import { page } from "$app/state";
	import type { StatusTone } from "@yard/shared/ui";
	import FeedbackInboxView from "../lib/FeedbackInboxView.svelte";
	import MakeFeedbackDialog from "../lib/MakeFeedbackDialog.svelte";
	import { FeedbackMakeDialog } from "../lib/make-dialog.svelte.ts";
	import { FeedbackInbox, type FeedbackEntry, type FeedbackSourceFilter, type FeedbackStateFilter } from "../lib/inbox.svelte.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import { viewRegistry } from "@yard/web/lib/views/registry.svelte.ts";
	import { projectStatus } from "@yard/web/lib/workspace/project-groups.ts";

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

	/** A project made from an entry, as the sidebar says it ("Working", "Ready for PR", "Merged"…), while it is open in this workspace. */
	function projectState(m: FeedbackEntry["made"][number]): { label: string; tone: StatusTone } | null {
		if (m.kind !== "project" || m.removed) return null;
		const container = session.containerState?.byId(m.id);
		return container ? projectStatus(container) : null;
	}

	// ── Making something from an entry, or from the selected entries together ──
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	/**
	 * "Prototype", "Write spec" and "New item": the start box in a dialog over the inbox, with the entries as its text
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
</script>

<svelte:head><title>Feedback · {workspace.name} · Yard</title></svelte:head>

<FeedbackInboxView
	{inbox}
	{base}
	org={page.params.org ?? ""}
	containerHref={(slug) => session.containerHref(slug)}
	{projectState}
	{ticketsOn}
	{landed}
	onmake={make}
	onmaketickets={makeTickets}
/>

{#if making}
	<MakeFeedbackDialog dialog={making} onclose={closeMake} />
{/if}
