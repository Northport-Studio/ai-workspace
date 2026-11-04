<script lang="ts">
	/*
	 * The workspace overview (Home): what needs doing (the start box, on the workspace's one draft, whose context is the
	 * sidebar's context box), the counts of its projects, what the person pinned (drop anything on it to pin it), a card
	 * per kind of resource with its repositories and files, then where they left off. A workspace's first run has three
	 * rows first: a machine, an agent, repositories. Old links with `?doc=`, `?sheet=` or `?canvas=` go to their pages.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { EntityRef } from "@yard/shared/entity";
	import { Button, FirstRun, GoalSteps, Icon, OverviewTiles, PinnedGrid, ResourceCards, ResourceRow, Spinner, type FirstRunRow } from "@yard/shared/ui";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { OverviewState } from "#lib/workspace/overview.svelte.ts";
	import { PeopleCount } from "#lib/workspace/people.svelte.ts";
	import { shareRequest } from "#lib/workspace/home.svelte.ts";
	import { useSidebar } from "#lib/workspace/sidebar.svelte.ts";
	import { openConnectRepos } from "#lib/repos/connect.ts";
	import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { pickUpRows } from "#lib/workspace/home-rows.ts";
	import { investigationHref, investigationsOf } from "#lib/workspace/investigations.ts";
	import { libraryHref } from "#lib/library/screen.svelte.ts";
	import { preferences } from "#lib/state/preferences.svelte.ts";
	import { prototypeHref } from "#lib/workspace/nav-items.svelte.ts";
	import { MAIN_SHEET } from "#lib/workspace/places.ts";
	import { FREQUENT_AT, listFor } from "#lib/workspace/recent.ts";
	import { goalDocIds } from "#lib/workspace/goal-docs.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { projectGroup } from "#lib/workspace/project-groups.ts";
	import StartBox from "#lib/workspace/StartBox.svelte";
	import BindPrompt from "#lib/crew/BindPrompt.svelte";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => {
		const query = page.url.searchParams;
		const doc = query.get("doc");
		const sheet = query.get("sheet");
		const canvas = query.get("canvas");
		if (!doc && !sheet && !canvas) return;
		const rest = new URLSearchParams(page.url.search);
		rest.delete("doc");
		if (!doc) rest.delete("sheet");
		const text = rest.size ? `?${rest}` : "";
		untrack(() => void goto(doc ? `${base}/docs/${encodeURIComponent(doc)}${text}` : `${base}/canvases/${encodeURIComponent(sheet ?? MAIN_SHEET)}${text}`, { replaceState: true }));
	});
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("home")));

	const draft = $derived(session.work);
	// New project from another page: the start box is what it came for.
	$effect(() => {
		const current = draft;
		const field = current?.inline[0];
		if (current?.dock === "open" && field)
			untrack(() => {
				current.close();
				field.focus();
			});
	});
	const PLACEHOLDER = "What needs doing?";
	const sidebar = useSidebar();
	const overview = untrack(() => new OverviewState(session, sidebar, () => base));
	$effect(() => untrack(() => void overview.load()));
	$effect(() => {
		void sidebar()?.repoRows.length;
		untrack(() => overview.loadRepos());
	});
	const people = new PeopleCount();
	$effect(() => untrack(() => void people.load(workspace.id)));
	const store = $derived(session.containerState);
	const loading = $derived(!store?.loaded);
	const needsYou = $derived(session.containers.filter((container) => ["needs_you", "review"].includes(projectGroup(container))).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));

	/**
	 * What this person opened lately in this workspace (their account's list, so never another person's), each one
	 * still there: a doc or prototype of the workspace, a project, an investigation. A file is kept as it was opened.
	 */
	const recent = $derived.by(() => {
		const sheets = session.sheets;
		if (!sheets?.loaded || !session.containerState?.loaded) return [];
		const { library } = sheets;
		// A goal's goal.md is not a doc of its own here: its goal's page shows it.
		const goalDocs = goalDocIds(session.goals?.ownDocs);
		const rows: { key: string; ref: EntityRef; label: string; note: string; href: string }[] = [];
		for (const item of listFor(preferences.value.recent ?? [], workspace.id)) {
			const common = { key: `${item.kind}:${item.id}`, label: item.title, note: `${item.count >= FREQUENT_AT ? "Often, last " : "Opened "}${relativeTime(item.at)}` };
			if (item.kind === "doc") {
				const doc = library.docs.find((d) => d.id === item.id);
				if (doc && !doc.archived && !goalDocs.has(doc.id)) rows.push({ ...common, label: doc.title, ref: { kind: "doc", id: item.id, label: doc.title }, href: libraryHref(base, doc.sheetId, { doc: item.id }) });
			} else if (item.kind === "prototype") {
				const proto = library.prototypes.find((p) => p.id === item.id);
				if (proto && !proto.archived) rows.push({ ...common, label: proto.title, ref: { kind: "prototype", id: item.id, label: proto.title }, href: prototypeHref(base, proto.sheetId, item.id) });
			} else if (item.kind === "project") {
				const container = session.containers.find((c) => c.id === item.id);
				if (container) rows.push({ ...common, label: container.title, ref: { kind: "project", id: container.slug, label: container.title }, href: `${base}/c/${container.slug}` });
			} else if (item.kind === "research") {
				const found = investigationsOf(sheets).find((i) => i.sheetId === item.id);
				if (found) rows.push({ ...common, label: found.title, ref: { kind: "canvas", id: found.sheetId, label: found.title }, href: investigationHref(base, found, sheets) });
			} else {
				rows.push({ ...common, ref: { kind: "file", id: item.id, label: item.title }, href: `${base}/files?path=${encodeURIComponent(item.id)}` });
			}
		}
		return rows.slice(0, 8);
	});
	const leftOff = $derived(
		pickUpRows({
			waiting: needsYou.map((container) => ({
				key: `project:${container.slug}`,
				ref: { kind: "project", id: container.slug, label: container.title },
				label: container.title,
				note: projectGroup(container) === "review" ? "Ready to review" : container.agentState === "error" ? "Stopped with an error" : "Waits for your answer",
				href: `${base}/c/${container.slug}`,
			})),
			tabs: (session.openTabs?.tabs ?? []).map((tab) => ({ key: tab.key, ref: tab.ref, label: tab.label, href: `${base}${tab.href}`, selected: tab.selection?.text, draft: tab.draft })),
			recent,
		}),
	);

	// ── First run ───────────────────────────────────────────────────
	const canAct = $derived(workspace.role !== "viewer" && session.canEdit);
	const firstRunRows = $derived.by((): FirstRunRow[] => {
		const account = draft?.agent.accounts.accounts.find((row) => row.status === "active");
		return [
			{ id: "machine", title: "A machine", text: "Where the agents run", icon: "server", done: workspace.runner?.online ? workspace.runner.name : null, action: workspace.runner ? "See its state" : "Connect a machine" },
			{ id: "agent", title: "An agent", text: "Your Claude, Codex or Cursor account", icon: "terminal", done: account ? account.label : null, action: "Sign in an agent" },
			{ id: "repos", title: "Your repositories", text: "Agents only work in the ones you pick", icon: "github", done: workspace.quickStart.steps.repo ? "Connected" : null, action: "Connect GitHub" },
		];
	});
	/** Until the guide is hidden, and only while something is missing that the start box cannot do without. */
	const firstRun = $derived(canAct && !!session.quickStart && firstRunRows.some((row) => !row.done && row.id !== "machine"));
	function firstRunAction(id: string) {
		if (id === "machine") return void goto(workspace.runner ? runnerSettingsUrl(page.url.href, workspace.runner.id) : `/${page.params.org}/settings?tab=runners`);
		if (id === "agent") return void goto("/account#agents");
		if (id === "repos") return void openConnectRepos();
	}
</script>

<svelte:head><title>Overview · {workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="home" data-overview>
	<header class="flex min-h-14 flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-6 py-2 max-sm:px-4" data-overview-head>
		<span class="flex flex-none items-center gap-1.5 text-small text-fg-muted max-sm:hidden"><Icon name="home" size={14} />Workspace</span>
		<h1 class="m-0 min-w-0 flex-1 truncate text-h2 font-bold" data-overview-name>{workspace.name}</h1>
		<Button variant="secondary" size="sm" onclick={() => (shareRequest.open = true)}><Icon name="users" size={14} /><span class="max-sm:sr-only">{people.count === undefined ? "People" : `${people.count} ${people.count === 1 ? "person" : "people"}`}</span></Button>
		{#if canAct}<Button variant="secondary" size="sm" onclick={() => void openSettings("general")}><Icon name="gear" size={14} /><span class="max-sm:sr-only">Settings</span></Button>{/if}
	</header>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[1080px] flex-col gap-6 px-8 pb-16 pt-6 max-sm:gap-4 max-sm:px-4 max-sm:pt-4">
			{#if firstRun}
				<FirstRun rows={firstRunRows} later onaction={firstRunAction} onlater={() => void session.setQuickStartHidden(true)} />
			{:else}
				{#if draft}
					{#if session.canEdit}<BindPrompt workspaceId={session.workspace!.id} agent={draft.agent} toast={(text, tone) => session.toast(text, tone)} />{/if}
					<div data-overview-composer><StartBox {draft} inline plain placeholder={PLACEHOLDER} rows={2} /></div>
				{/if}
				<!-- Goal mode: what a goal goes through, right under the composer. -->
				{#if draft?.mode === "goal"}<GoalSteps />{/if}
			{/if}
			<OverviewTiles tiles={overview.tiles} onnavigate={(href) => void goto(href)} />
			<section class="flex flex-col gap-3" aria-labelledby="overview-pinned" data-overview-section="pinned">
				<div class="flex items-baseline gap-2">
					<Icon name="pin" size={16} class="flex-none self-center" />
					<h2 id="overview-pinned" class="m-0 text-h3 font-bold">Pinned</h2>
					<span class="text-body text-fg-muted" data-overview-pinned-count>{overview.pinned.length}</span>
					<span class="flex-1"></span>
					{#if session.canEdit}<span class="text-small text-accent-text max-sm:hidden">Drag anything here to pin it</span>{/if}
				</div>
				<PinnedGrid items={overview.pinned} missing={overview.missingPinned} canEdit={session.canEdit} onnavigate={(href) => void goto(href)} ondrop={(refs, at) => overview.pin(refs, at)} onunpin={(card) => overview.unpin(card)} />
			</section>
			<section class="flex flex-col gap-3" aria-labelledby="overview-resources" data-overview-section="resources">
				<h2 id="overview-resources" class="m-0 text-h3 font-bold">Resources</h2>
				<ResourceCards cards={overview.cards} onnavigate={(href) => void goto(href)} ondropfiles={(card, files) => card.id === "files" && void overview.upload(files)} />
			</section>
			{#if !firstRun}
				{#if loading}
					<p class="m-0 flex items-center gap-2 text-body text-fg-muted" role="status" data-home-state="loading"><Spinner size={14} />Loading where you left off.</p>
				{:else if leftOff.length}
					<section class="flex flex-col gap-2" aria-labelledby="home-left-off" data-home-section="pick-up">
						<h2 id="home-left-off" class="m-0 text-h3 font-bold">Pick up where you left off</h2>
						<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-panel border border-line bg-surface p-0">
							{#each leftOff as row (row.key)}
								<li class="min-w-0" data-home-row={row.ref.id}>
									<ResourceRow ref={row.ref as EntityRef} label={row.label} href={row.href} onopen={() => void goto(row.href)}>
										{#snippet trailing()}<span class="truncate text-small text-fg-muted max-sm:max-w-[120px]" data-home-note>{row.note}</span>{/snippet}
									</ResourceRow>
								</li>
							{/each}
						</ul>
					</section>
				{/if}
			{/if}
		</div>
	</div>
</div>
