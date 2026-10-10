<script lang="ts">
	/*
	 * Quick start: five things that show what a workspace does. A row is done from what the workspace holds
	 * (`workspace.quickStart.steps`, computed by the API), never from a press here; each row's one button opens the real
	 * place for its step. The guide is a page, not a dialog: it blocks nothing and can be hidden.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { InsightSource } from "@yard/shared/contract";
	import { QuickStartRow } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import MonitorDialogs from "#lib/monitors/MonitorDialogs.svelte";
	import { monitorsOf } from "#lib/monitors/store.svelte.ts";
	import { MonitorsViewState } from "#lib/monitors/view.svelte.ts";
	import { hub } from "#lib/realtime/hub.ts";
	import { tabName } from "#lib/state/sheets.svelte.ts";
	import { QUICK_START_VIEW, useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	const guide = $derived(workspace.quickStart);
	const steps = $derived(guide.steps);
	const canEdit = $derived(workspace.role !== "viewer");

	// A chat message written here says so: the workspace agent then knows the steps and can do one.
	$effect(() => untrack(() => session.setView(QUICK_START_VIEW)));

	// What the workspace holds changes elsewhere (a board, a project, a monitor): the rows are read again when it does.
	$effect(() => {
		const id = workspace.id;
		let timer: ReturnType<typeof setTimeout> | null = null;
		const again = () => {
			if (timer) return;
			timer = setTimeout(() => {
				timer = null;
				void session.refresh();
			}, 400);
		};
		void untrack(() => session.refresh());
		const off = hub.subscribe(`ws:${id}`, (event) => {
			if (["canvas.dirty", "sheets.changed", "monitor.changed", "container.status", "history.changed"].includes(event.name)) again();
		});
		return () => {
			off();
			if (timer) clearTimeout(timer);
		};
	});

	/** The first board, by name: where the steps that need a board go. */
	const board = $derived(session.sheets?.firstBoard?.name ?? tabName({ id: null, name: "" }));

	// The databases of the workspace: with none, the last step connects one first.
	let sources = $state.raw<InsightSource[] | null>(null);
	const connect = $derived(new MonitorsViewState(monitorsOf(workspace.id), (text, tone) => session.toast(text, tone)));
	let connecting = $state(false);
	async function loadSources() {
		try {
			sources = (await unwrap(api.GET("/v1/workspaces/{ws}/insights/sources", { params: { path: { ws: workspace.id } } }))).sources as InsightSource[];
		} catch {
			// Taken as none: the stat form on the board says the same and offers to connect one.
			sources = [];
		}
	}
	$effect(() => untrack(() => void loadSources()));
	$effect(() => {
		// The dialog closed: with a database, the stat form opens on the first board.
		if (!connecting || connect.dialog) return;
		untrack(() => {
			connecting = false;
			if (!connect.connected) return;
			void loadSources();
			session.onBoard("stat");
		});
	});

	function pin() {
		void goto(base);
		session.toast("To pin: select a block, then choose Pin in the bar that appears. Pinned blocks go into every chat and every project.");
	}

	function monitors() {
		if (session.draftMonitors) return session.draftMonitors();
		void goto(`${base}/monitors`);
	}

	function stat() {
		if (sources && sources.length === 0) {
			connecting = true;
			return connect.open("source");
		}
		session.onBoard("stat");
	}

	let hiding = $state(false);
	async function hide() {
		hiding = true;
		const hidden = await session.setQuickStartHidden(true);
		hiding = false;
		if (!hidden) return;
		session.toast("The guide is hidden. The workspace menu in the top bar brings it back.");
		void goto(base);
	}

	const pinnedCount = $derived(session.pinned.length);
	const rows = $derived([
		{
			id: "repo",
			done: steps.repo,
			title: "Put a repository on a board",
			text: steps.repo ? "A repository is on a board. The agent can read it, and projects can get it as a worktree." : "Add one of your repositories to a board. The agent can read it, and projects can get it as a worktree.",
			action: "Add a repository",
			run: () => session.onBoard("repo"),
		},
		{
			id: "pin",
			done: steps.pin,
			title: "Pin what every project should know",
			text: steps.pin ? `${pinnedCount > 0 ? `${pinnedCount} ${pinnedCount === 1 ? "block is" : "blocks are"} pinned` : "Something is pinned"}. Every chat and every project starts with what is pinned.` : "Select a block on a board and choose Pin. Every chat and every project starts with what is pinned.",
			action: `Open ${board}`,
			run: pin,
		},
		{
			id: "spec",
			done: steps.spec,
			title: "Write a spec and make a project from it",
			text: steps.spec ? "A project was made from a spec. Its agent does the work in worktrees of its own." : "Collect notes on a board, add a spec block and link them to it. \"Write spec\" makes the project that does the work.",
			action: `Add a spec to ${board}`,
			run: () => session.onBoard("spec"),
		},
		{
			id: "monitors",
			done: steps.monitors,
			title: "Draft monitors from your repositories",
			text: steps.monitors ? "A monitor is running. It was a draft until someone turned it on." : "The agent reads the code and puts draft flows, cron monitors and environments on a board. Nothing runs until you turn them on.",
			action: session.draftMonitors ? "Draft monitors" : "Open Monitors",
			run: monitors,
		},
		{
			id: "stats",
			done: steps.stats,
			title: "Ask your database a question",
			text: steps.stats ? "A stat on a board shows an answer from your database. Its query was approved before it ran." : "Connect a PostgreSQL database, read-only, and add a stat to a board: a number, a graph or a table.",
			action: sources && sources.length === 0 ? "Connect a database" : "Add a stat",
			run: stat,
		},
	]);
	/** The first step still open: its button is the page's one primary button. */
	const next = $derived(rows.find((row) => !row.done)?.id ?? null);
</script>

<svelte:head><title>Quick start · {workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="start" data-quick-start={`${guide.done}/${guide.total}`}>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[820px] flex-col gap-4 px-10 pb-16 pt-8 max-sm:px-4 max-sm:pt-5">
			<header class="flex flex-wrap items-start gap-x-6 gap-y-2">
				<div class="flex min-w-0 flex-1 basis-[320px] flex-col gap-2">
					<h1 class="m-0 text-h1 font-bold">Quick start</h1>
					<p class="m-0 max-w-[60ch] text-body text-fg-muted" data-quick-start-lead>
						{guide.done >= guide.total ? "All five are done. This guide stays here for as long as you want it." : "Five things that show what this workspace does. Do them in any order, or skip them."}
					</p>
				</div>
				{#if canEdit && !guide.hiddenAt}
					<button type="button" class="flex min-h-9 flex-none items-center rounded-control border-none bg-transparent px-2 text-body font-medium text-fg hover:bg-surface-hover disabled:opacity-60 max-sm:min-h-11 max-sm:-ml-2" disabled={hiding} data-quick-start-hide onclick={() => void hide()}>Hide this guide</button>
				{/if}
			</header>

			{#if !session.runnerOnline}
				<p class="m-0 text-small text-warn-text" role="status" data-quick-start-offline>The runner is offline, so boards cannot be changed right now. The steps open again when it is back.</p>
			{/if}

			<ul class="m-0 flex list-none flex-col p-0" aria-label="Steps" data-quick-start-rows>
				{#each rows as row (row.id)}
					<QuickStartRow step={row.id} title={row.title} done={row.done} action={canEdit ? row.action : undefined} primary={row.id === next} disabled={!session.canEdit && row.id !== "monitors"} onaction={row.run}>{row.text}</QuickStartRow>
				{/each}
			</ul>
		</div>
	</div>
</div>

<MonitorDialogs view={connect} oncreated={() => {}} />
