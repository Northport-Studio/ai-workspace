<script lang="ts">
	/*
	 * The workspace's Home: its name with its projects' counts, its people and settings, the one composer (the start box,
	 * on the workspace's one draft) with the line saying what starting does, then Needs you (everything that waits on the
	 * person, each with its one action) and Recent files (led by open tabs left unfinished). A new, empty workspace says where to start instead. A workspace's first
	 * run with no agent signed in shows its rows above the composer. Pins live in the sidebar's Pinned (and on
	 * /pinned). Old links with `?doc=`, `?sheet=` or `?canvas=` go to their pages.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { EntityRef } from "@yard/shared/entity";
	import { Button, FirstRun, GoalSteps, HomeList, Icon, IconButton, OverviewTiles, type FirstRunRow, type HomeListRow, type IconName } from "@yard/shared/ui";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { OverviewState } from "#lib/workspace/overview.svelte.ts";
	import { PeopleCount } from "#lib/workspace/people.svelte.ts";
	import { shareRequest } from "#lib/workspace/home.svelte.ts";
	import { useSidebar } from "#lib/workspace/sidebar.svelte.ts";
	import { openConnectRepos } from "#lib/repos/connect.ts";
	import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { needsYouRows } from "#lib/workspace/home-lists.ts";
	import { investigationHref, investigationsOf } from "#lib/workspace/investigations.ts";
	import { libraryHref } from "#lib/library/screen.svelte.ts";
	import { preferences } from "#lib/state/preferences.svelte.ts";
	import { goalHref, prototypeHref } from "#lib/workspace/nav-items.svelte.ts";
	import { MAIN_SHEET, tabHref } from "#lib/workspace/places.ts";
	import { FREQUENT_AT, listFor } from "#lib/workspace/recent.ts";
	import { kindNote, pickUpRows } from "#lib/workspace/home-rows.ts";
	import { goalDocIds } from "#lib/workspace/goal-docs.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import type { WorkMode } from "@yard/shared/ui";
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
	const PLACEHOLDER = "What needs doing? Type @ to add context, / for actions.";
	const sidebar = useSidebar();
	const overview = untrack(() => new OverviewState(session, sidebar, () => base));
	$effect(() => untrack(() => void overview.load()));
	const people = new PeopleCount();
	$effect(() => untrack(() => void people.load(workspace.id)));
	const loading = $derived(!session.containerState?.loaded);
	const open = (href: string) => void goto(href);

	// ── Needs you ───────────────────────────────────────────────────
	// Projects and goals, and the docs, prototypes, research and sheets whose chat asks something (as the sidebar's Active).
	const needsYou = $derived(needsYouRows(session.containers, session.goals?.items ?? [], { project: (slug) => `${base}/c/${slug}`, goal: (id) => goalHref(base, id) }, open, sidebar()?.asking ?? []));

	// ── Recent files ────────────────────────────────────────────────
	const KIND: Record<string, { word: string; icon: IconName }> = {
		doc: { word: "Doc", icon: "note" },
		prototype: { word: "Prototype", icon: "monitor" },
		project: { word: "Project", icon: "layers" },
		research: { word: "Research", icon: "search" },
		canvas: { word: "Sheet", icon: "sheet" },
		repo: { word: "Repository", icon: "repo" },
		file: { word: "File", icon: "file" },
		goal: { word: "Goal", icon: "target" },
	};
	const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
	/**
	 * What this person opened lately in this workspace (their account's list, so never another person's), each one
	 * still there; then, to fill the list, the workspace's newest docs, prototypes, sheets and repositories.
	 */
	const recent = $derived.by((): HomeListRow[] => {
		const sheets = session.sheets;
		if (!sheets?.loaded || !session.containerState?.loaded) return [];
		const { library } = sheets;
		// A goal's goal.md is not a doc of its own here: its goal's page shows it.
		const goalDocs = goalDocIds(session.goals?.ownDocs);
		const rows: HomeListRow[] = [];
		const seen = new Set<string>();
		let often = false;
		const push = (kind: string, ref: EntityRef, label: string, href: string, when: string, who?: string) => {
			const key = `${kind}:${ref.id}`;
			if (seen.has(key)) return;
			seen.add(key);
			const known = kind === "file" && IMAGE.test(label) ? { word: "Image", icon: "image" as const } : (KIND[kind] ?? KIND.file!);
			rows.push({ key, ref, icon: known.icon, label, href, kind: kindNote(known.word, often), who, when, data: { "data-home-row": ref.id } });
		};
		for (const item of listFor(preferences.value.recent ?? [], workspace.id)) {
			const when = relativeTime(item.at);
			// Opened often lately: "Doc · opened often", as listFor puts these first.
			often = item.count >= FREQUENT_AT;
			if (item.kind === "doc") {
				const doc = library.docs.find((d) => d.id === item.id);
				if (doc && !doc.archived && !goalDocs.has(doc.id)) push("doc", { kind: "doc", id: item.id, label: doc.title }, doc.title, libraryHref(base, doc.sheetId, { doc: item.id }), when);
			} else if (item.kind === "prototype") {
				const proto = library.prototypes.find((p) => p.id === item.id);
				if (proto && !proto.archived) push("prototype", { kind: "prototype", id: item.id, label: proto.title }, proto.title, prototypeHref(base, proto.sheetId, item.id), when);
			} else if (item.kind === "project") {
				const container = session.containers.find((c) => c.id === item.id);
				if (container) push("project", { kind: "project", id: container.slug, label: container.title }, container.title, `${base}/c/${container.slug}`, when, container.createdBy?.name);
			} else if (item.kind === "research") {
				const found = investigationsOf(sheets).find((i) => i.sheetId === item.id);
				if (found) push("research", { kind: "canvas", id: found.sheetId, label: found.title }, found.title, investigationHref(base, found, sheets), when);
			} else {
				push("file", { kind: "file", id: item.id, label: item.title }, item.title, `${base}/files?path=${encodeURIComponent(item.id)}`, when);
			}
		}
		often = false;
		const newest = [...library.docs.filter((doc) => !doc.archived && !goalDocs.has(doc.id))].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
		for (const doc of newest) push("doc", { kind: "doc", id: doc.id, label: doc.title }, doc.title, libraryHref(base, doc.sheetId, { doc: doc.id }), relativeTime(doc.createdAt));
		for (const proto of library.prototypes.filter((p) => !p.archived)) push("prototype", { kind: "prototype", id: proto.id, label: proto.title }, proto.title, prototypeHref(base, proto.sheetId, proto.id), "");
		for (const sheet of sheets.canvases ?? []) if (sheet.id) push("canvas", { kind: "canvas", id: sheet.id, label: sheet.name || "Sheet" }, sheet.name || "Sheet", tabHref(base, sheet.id), relativeTime((sheet as { updatedAt?: string }).updatedAt));
		for (const repo of sidebar()?.repoRows ?? []) push("repo", { kind: "repo", id: repo.id, label: repo.title }, repo.title, repo.href ?? `${base}/repos`, "");
		// The open tabs left unfinished lead (unsent text, a selection), each saying how it was left; then 5 of the rest.
		const tabs = (session.openTabs?.tabs ?? []).map((tab) => ({ key: tab.key, ref: tab.ref, label: tab.label, href: `${base}${tab.href}`, selected: tab.selection?.text, draft: tab.draft }));
		return pickUpRows(tabs, rows, (tab) => {
			const known = KIND[tab.ref.kind] ?? KIND.file!;
			const label = rows.find((row) => row.ref?.kind === tab.ref.kind && row.ref.id === tab.ref.id)?.label ?? tab.label;
			return { key: `tab:${tab.key}`, ref: tab.ref, icon: known.icon, label, href: tab.href, kind: known.word, when: "Open tab", data: { "data-home-row": tab.ref.id, "data-home-tab": tab.key } };
		});
	});

	// ── A new, empty workspace ──────────────────────────────────────
	const empty = $derived(!loading && !!session.sheets?.loaded && session.containers.length === 0 && (session.sheets?.library.docs.length ?? 0) === 0 && (session.sheets?.library.prototypes.length ?? 0) === 0);
	const hasRepo = $derived(!!workspace.quickStart.steps.repo || (sidebar()?.repoRows.length ?? 0) > 0);
	/** A Start here row: the composer in that mode, its field focused. */
	function startIn(mode: WorkMode) {
		const current = draft;
		if (!current) return;
		current.choose(mode);
		current.inline[0]?.focus();
	}
	const starters = $derived.by((): HomeListRow[] => {
		const agent = draft?.agent.provider ? (draft.agent.agents.find((entry) => entry.id === draft!.agent.provider)?.label ?? "The agent") : "The agent";
		return [
			...(hasRepo ? [] : [{ key: "repo", label: "Connect a repository", detail: "Agents work on its code, each in its own container. Ask, Project and Prototype need one.", action: { label: "Connect GitHub", primary: true, onclick: () => void openConnectRepos() }, data: { "data-home-start": "repo" } }]),
			{ key: "ask", label: "Ask about your code", detail: `${agent} reads it and answers. Nothing is changed.`, action: { label: "Ask a question", onclick: () => startIn("ask") }, data: { "data-home-start": "ask" } },
			{ key: "work", label: "Change your code", detail: "A project works on a new branch. You review the diff and merge.", action: { label: "Start a project", onclick: () => startIn("work") }, data: { "data-home-start": "work" } },
			{ key: "prototype", label: "Mock up a screen", detail: "It draws screens on your product's own pages for people to comment on.", action: { label: "Make a prototype", onclick: () => startIn("prototype") }, data: { "data-home-start": "prototype" } },
			{ key: "goal", label: "Set a goal", detail: "Agents plan it, start projects and keep going until it is done, within a budget.", action: { label: "Set a goal", onclick: () => startIn("goal") }, data: { "data-home-start": "goal" } },
		];
	});
	let uploadPicker = $state<HTMLInputElement>();
	let filesOver = $state(false);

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

<svelte:head><title>Home · {workspace.name} · Yard</title></svelte:head>

<div class="min-h-0 min-w-0 flex-1 overflow-y-auto" data-view="home" data-overview data-scroll>
	<div class="flex w-full max-w-[1064px] flex-col gap-8 px-6 pb-16 pt-8 max-sm:gap-6 max-sm:px-4 max-sm:pt-4">
		<header class="flex min-h-9 items-center gap-2" data-overview-head>
			<div class="flex min-w-0 flex-1 flex-col gap-1">
				<h1 class="m-0 min-w-0 break-words text-h1 font-bold max-sm:text-h2" data-overview-name>{workspace.name}</h1>
				<!-- The projects' counts in one line of links, "2 need you · 1 working · 3 ready to review · 2 goals"; none when all are 0. -->
				{#if !loading && !empty}<OverviewTiles tiles={overview.tiles} variant="line" onnavigate={open} />{/if}
			</div>
			<span class="max-sm:hidden"><Button variant="secondary" size="md" onclick={() => (shareRequest.open = true)}><Icon name="users" size={16} />{people.count === undefined ? "People" : `${people.count} ${people.count === 1 ? "person" : "people"}`}</Button></span>
			{#if canAct}<span class="max-sm:hidden"><IconButton label="Workspace settings" variant="outline" size={36} onclick={() => void openSettings("general")}><Icon name="gear" size={16} /></IconButton></span>{/if}
		</header>

		{#if firstRun}
			<FirstRun rows={firstRunRows} later onaction={firstRunAction} onlater={() => void session.setQuickStartHidden(true)} />
		{:else}
			{#if draft}
				{#if session.canEdit}<BindPrompt workspaceId={session.workspace!.id} agent={draft.agent} toast={(text, tone) => session.toast(text, tone)} />{/if}
				<div class="-mt-2" data-overview-composer><StartBox {draft} inline plain placeholder={PLACEHOLDER} rows={2} /></div>
			{/if}
			<!-- Goal mode: what a goal goes through, right under the composer. -->
			{#if draft?.mode === "goal"}<GoalSteps />{/if}
		{/if}

		{#if empty && !firstRun}
			<section class="flex flex-col gap-3" aria-labelledby="home-start" data-home-section="start">
				<h2 id="home-start" class="m-0 text-h3 font-bold">Start here</h2>
				<p class="m-0 text-body text-fg-muted">Yard runs agents on your repositories, each in its own container. Pick one to see how it works, or type above.</p>
				<HomeList rows={starters} label="Start here" />
			</section>
		{/if}

		<section class="flex flex-col gap-3" aria-labelledby="home-needs" data-home-section="needs-you">
			<div class="flex items-baseline gap-3">
				<h2 id="home-needs" class="m-0 flex-1 text-h3 font-bold">Needs you</h2>
				{#if !empty}<a class="text-body font-medium text-accent-text no-underline hover:underline" href="{base}/projects">All projects</a>{/if}
			</div>
			<HomeList rows={needsYou} label="Needs you" loading={loading ? 3 : 0} empty="Nothing needs you. Questions and reviews from agents show here." onopen={(row) => row.href && open(row.href)} />
		</section>

		<!-- Files from the computer dropped on Recent files (or on its empty box) go into uploads/, as Upload does. -->
		<section
			class={["flex flex-col gap-3 rounded-panel", filesOver && recent.length && "outline-2 outline-offset-4 outline-dashed outline-focus"]}
			aria-labelledby="home-recent"
			data-home-section="recent"
			ondragover={(event) => {
				if (!session.canEdit || !event.dataTransfer?.types.includes("Files")) return;
				event.preventDefault();
				filesOver = true;
			}}
			ondragleave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && (filesOver = false)}
			ondrop={(event) => {
				filesOver = false;
				const files = [...(event.dataTransfer?.files ?? [])];
				if (!files.length || !session.canEdit) return;
				event.preventDefault();
				void overview.upload(files);
			}}
		>
			<div class="flex items-baseline gap-3">
				<h2 id="home-recent" class="m-0 flex-1 text-h3 font-bold">{empty ? "Files" : "Recent files"}</h2>
				{#if !empty}<a class="text-body font-medium text-accent-text no-underline hover:underline" href="{base}/files">All files</a>{/if}
			</div>
			{#if recent.length || loading}
				<HomeList rows={recent} label="Recent files" loading={loading ? 5 : 0} onopen={(row) => row.href && open(row.href)} />
			{:else}
				<!-- Nothing yet: drop files here to upload them, or connect a repository. -->
				<div
					class={["flex flex-wrap items-center gap-3 rounded-panel border border-dashed p-6", filesOver ? "border-focus bg-accent-subtle" : "border-gray-9"]}
					role="region"
					aria-label="Files"
					data-home-files-empty
				>
					<p class="m-0 min-w-[min(100%,240px)] flex-1 text-body"><b class="font-bold">No files yet.</b> <span class="text-fg-muted">Drop docs, images or PDFs here, or connect a repository.</span></p>
					{#if session.canEdit}
						<input bind:this={uploadPicker} type="file" multiple class="hidden" tabindex="-1" aria-hidden="true" onchange={(event) => void overview.upload([...(event.currentTarget.files ?? [])])} />
						<Button variant="secondary" loading={overview.uploading} onclick={() => uploadPicker?.click()}><Icon name="paperclip" size={16} />Upload</Button>
						{#if !hasRepo}<Button variant="secondary" onclick={() => void openConnectRepos()}><Icon name="repo" size={16} />Connect a repository</Button>{/if}
					{/if}
				</div>
			{/if}
		</section>
	</div>
</div>
