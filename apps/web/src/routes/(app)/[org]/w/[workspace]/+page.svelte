<script lang="ts">
	/*
	 * The workspace's Home: its name with its projects' counts (what needs you, what works, what waits for a review, each
	 * a link), its people and settings, the one composer (the start box, on the workspace's one draft), then a look back:
	 * This week (lines changed, how long a project takes from start to done, criteria met, docs written) and Recently
	 * done (projects closed or finished, docs written). What waits on the person is the sidebar's Projects and the
	 * Inbox; files are on Files. A new, empty workspace says where to start instead. A workspace's first run with no
	 * agent signed in shows its rows above the composer. Old links with `?doc=`, `?sheet=` or `?canvas=` go to their pages.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, FirstRun, HomeList, Icon, IconButton, OverviewTiles, type FirstRunRow, type HomeListRow } from "@yard/shared/ui";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { OverviewState } from "#lib/workspace/overview.svelte.ts";
	import { PeopleCount } from "#lib/workspace/people.svelte.ts";
	import { shareRequest } from "#lib/workspace/home.svelte.ts";
	import { useSidebar } from "#lib/workspace/sidebar.svelte.ts";
	import { openConnectRepos } from "#lib/repos/connect.ts";
	import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { recentlyDone, weekStats } from "#lib/workspace/home-activity.ts";
	import { libraryHref } from "#lib/library/screen.svelte.ts";
	import { MAIN_SHEET } from "#lib/workspace/places.ts";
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

	// ── A look back ─────────────────────────────────────────────────
	// The open projects and the closed ones, and the docs: what the week did, and what was done lately.
	const projects = $derived([...session.containers, ...(session.containerState?.closed ?? [])]);
	const docs = $derived(session.sheets?.library.docs ?? []);
	const libraryReady = $derived(!!session.sheets?.loaded && !loading);
	const stats = $derived(libraryReady ? weekStats(projects, docs) : []);
	const done = $derived<HomeListRow[]>(libraryReady ? recentlyDone(projects, docs, { project: (slug) => `${base}/c/${slug}`, doc: (id, sheetId) => libraryHref(base, sheetId, { doc: id }) }) : []);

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
				<!-- The projects' counts in one line of links, "2 need you · 1 working · 3 ready to review"; none when all are 0. -->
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

		{/if}

		{#if empty && !firstRun}
			<section class="flex flex-col gap-3" aria-labelledby="home-start" data-home-section="start">
				<h2 id="home-start" class="m-0 text-h3 font-bold">Start here</h2>
				<p class="m-0 text-body text-fg-muted">Yard runs agents on your repositories, each in its own container. Pick one to see how it works, or type above.</p>
				<HomeList rows={starters} label="Start here" />
			</section>
		{/if}

		{#if !empty && stats.length}
			<section class="flex flex-col gap-3" aria-labelledby="home-week" data-home-section="week">
				<h2 id="home-week" class="m-0 text-h3 font-bold">This week</h2>
				<OverviewTiles tiles={stats} onnavigate={open} />
			</section>
		{/if}

		<!-- Files from the computer dropped on Recently done (or on the empty box) go into uploads/, as Upload does. -->
		<section
			class={["flex flex-col gap-3 rounded-panel", filesOver && !empty && "outline-2 outline-offset-4 outline-dashed outline-focus"]}
			aria-labelledby="home-done"
			data-home-section={empty ? "files" : "done"}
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
				<h2 id="home-done" class="m-0 flex-1 text-h3 font-bold">{empty ? "Files" : "Recently done"}</h2>
				{#if !empty}
					<a class="text-body font-medium text-accent-text no-underline hover:underline" href="{base}/projects">All projects</a>
					<a class="text-body font-medium text-accent-text no-underline hover:underline" href="{base}/files">All files</a>
				{/if}
			</div>
			{#if !empty}
				<HomeList rows={done} label="Recently done" loading={libraryReady ? 0 : 4} empty="Nothing finished in the last two weeks. Closed projects, work ready for review and new docs show here." onopen={(row) => row.href && open(row.href)} />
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
