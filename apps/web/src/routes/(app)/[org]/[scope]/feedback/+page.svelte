<script lang="ts">
	/*
	 * Feedback (core since spec D5; it was a mod): `/[org]/[scope]/feedback` is one project's feedback inbox (pick a
	 * project in the `all` scope): what people sent through its hosted form and the API, Yard's own Feedback button when
	 * an instance admin sends it here, and the follow-ups a closed item left open. `?source=` and `?state=` are the
	 * filters, `?entry=<id>` lands on one entry. The page makes the `FeedbackInbox` and answers what needs the project;
	 * `FeedbackInboxView` draws it. Off in Settings › Features, the page says so and keeps the data.
	 */
	import { untrack } from "svelte";
	import { goto, replaceState } from "$app/navigation";
	import { page } from "$app/state";
	import { feedbackRequestsText } from "@yard/shared";
	import { EmptyState, PageShell } from "@yard/shared/ui";
	import FeatureOff from "#lib/features/FeatureOff.svelte";
	import FeedbackInboxView from "#lib/feedback/FeedbackInboxView.svelte";
	import { FeedbackInbox, type FeedbackEntry, type FeedbackSourceFilter, type FeedbackStateFilter } from "#lib/feedback/inbox.svelte.ts";
	import { MadeStates } from "#lib/feedback/made-states.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const org = getOrgState();
	const shell = getShellState();
	const panel = getPanelState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const role = $derived(org.org?.role ?? "viewer");
	const canEdit = $derived(role !== "viewer" && role !== "guest");
	const off = $derived(!!shell?.frame.featuresOff.has("feedback"));
	const settingsHref = $derived(scope === "all" ? `/${slug}/settings/features` : `/${slug}/${scope}/settings/features`);
	const base = $derived(`/${slug}/${scope}`);

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});

	/** The inbox of the project in view; a new one when the project changes. */
	let inbox = $state.raw<FeedbackInbox | null>(null);
	$effect(() => {
		const p = project;
		if (!p || off) return;
		const made = untrack(() => new FeedbackInbox({ workspaceId: p.id, workspaceName: p.name, canEdit: () => canEdit, toast: (text, tone, action) => toasts.show(text, tone, action), scope: `/${slug}/${p.key ?? scope}` }));
		inbox = made;
		void made.start();
		return () => {
			made.remember();
			made.dispose();
			if (inbox === made) inbox = null;
		};
	});

	// The state chip of each project an entry made ("Working", "Merged"…), read once per project.
	const madeStates = $derived(inbox ? untrack(() => new MadeStates()) : null);
	$effect(() => {
		const entries = inbox?.entries;
		const states = madeStates;
		if (states) untrack(() => states.load(entries));
	});

	// The rail's Feedback badge counts what is new: read again once an entry here changes state.
	let seenNew: number | null = null;
	$effect(() => {
		const fresh = inbox?.stateCounts.new;
		if (fresh === undefined) return;
		if (seenNew !== null && fresh !== seenNew) untrack(() => shell?.refetchSoon());
		seenNew = fresh;
	});

	// The source and state shown are in the address (`?source=follow-ups&state=done`): a reload keeps them.
	const SOURCES: readonly FeedbackSourceFilter[] = ["feedback", "follow-ups", "all"];
	const STATES: readonly FeedbackStateFilter[] = ["all", "new", "seen", "in_progress", "done"];
	$effect(() => {
		const box = inbox;
		const source = page.url.searchParams.get("source");
		const state = page.url.searchParams.get("state");
		if (!box) return;
		untrack(() => {
			if (source && SOURCES.includes(source as FeedbackSourceFilter) && source !== box.source) box.filterSource(source as FeedbackSourceFilter);
			if (state && STATES.includes(state as FeedbackStateFilter) && state !== box.state) box.filter(state as FeedbackStateFilter);
		});
	});
	$effect(() => {
		const box = inbox;
		if (!box) return;
		const source = box.source;
		const state = box.state;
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

	/** An item made from an entry (a project's container once): its old address resolves to the item (`legacy.ts`). */
	const containerHref = (itemSlug: string) => `/${slug}/w/${project?.slug ?? scope}/c/${itemSlug}`;

	/** New item: a draft per entry to change first, then one item each, listed on its entry. */
	const draftItems = (entries: FeedbackEntry[]) => inbox?.draftItems(entries, page.url.host, () => void goto(`${base}/items`));

	/**
	 * Prototype and Write spec: the agent in Ask is handed the entries' requests, ready to send. What it makes is
	 * linked on the entries by the agent (`yard feedback`), not here.
	 */
	async function make(entries: FeedbackEntry[], mode: "work" | "prototype", specFirst: boolean) {
		const request = feedbackRequestsText(
			entries.map((entry) => ({ ...entry, host: entry.source === "yard" ? page.url.host : null })),
			mode === "prototype" ? 2000 : 20_000,
		);
		const ask = mode === "prototype" ? "Make a prototype from this feedback." : specFirst ? "Write a spec for this feedback, then wait for me." : "Work on this feedback.";
		const ids = entries.map((entry) => entry.id).join(", ");
		const text = `${ask} (feedback ${ids})\n\n${request}`;
		if (panel) {
			panel.askAbout(text);
			return;
		}
		await copyText(text);
		commands.run("ask");
		toasts.show("The request is copied: paste it into Ask");
	}

	// ── `?entry=<id>` lands on that entry, in the archive when it is there ──
	const wanted = $derived(page.url.searchParams.get("entry"));
	let landed = $state<string | null>(null);
	let searched = false;
	$effect(() => {
		const box = inbox;
		const id = wanted;
		const entries = box?.entries;
		if (!box || !id || !entries || landed === id) return;
		if (entries.some((e) => e.id === id)) {
			landed = id;
			if (!box.shown?.some((e) => e.id === id))
				untrack(() => {
					box.filterSource("all");
					box.filter("all");
				});
			requestAnimationFrame(() => document.querySelector(`[data-feedback-entry-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center" }));
		} else if (!searched) {
			searched = true;
			untrack(() => box.show(box.view === "inbox" ? "archived" : "inbox"));
		}
	});
</script>

<svelte:head><title>Feedback{project ? ` · ${project.name}` : ""} · Yard</title></svelte:head>

{#if off}
	<PageShell title="Feedback"><FeatureOff feature="feedback" {settingsHref} icon="megaphone" /></PageShell>
{:else if project === null}
	<PageShell title="Feedback">
		<EmptyState size="page" icon="megaphone" title="Pick a project" data={{ "data-feedback-pick": "" }}>Feedback is kept per project: pick one in the project switcher to see its inbox.</EmptyState>
	</PageShell>
{:else if scopes.loaded && project === undefined}
	<PageShell title="Feedback">
		<EmptyState size="page" icon="megaphone" title="No such project">No project here has the key {scope}.</EmptyState>
	</PageShell>
{:else if inbox}
	<FeedbackInboxView {inbox} {base} org={slug} {containerHref} projectState={madeStates?.of} {landed} onmake={(entries, mode, specFirst) => void make(entries, mode, specFirst)} onmakeitems={draftItems} />
{/if}
