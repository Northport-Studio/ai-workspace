<script lang="ts">
	/*
	 * Mods: every mod this workspace can see (By Yard's, the org's, the workspace's and the person's own), filtered by
	 * where it shows (sidebar, project tab, doc block, agent), each with a switch for the workspace and for "just me".
	 * A mod with drafts waiting says so; its page has the drafts, its files and its history. Make a mod starts one with
	 * an agent; mods still being made (only a draft so far) are listed apart and open in the editor. docs/public/mods/.
	 */
	import type { ModSummary, PendingMod } from "@yard/shared/contract";
	import { Button, Icon, Segmented, Status, Tag, Toggle } from "@yard/shared/ui";
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { goto } from "$app/navigation";
	import { api, unwrap } from "#lib/api.ts";
	import AddFromGitHub from "#lib/mods/AddFromGitHub.svelte";
	import MakeModDialog from "#lib/mods/MakeModDialog.svelte";
	import { AddFromGitHubState } from "#lib/mods/add-from-github.svelte.ts";
	import { MakeModState, type MakeFor } from "#lib/mods/make-mod-dialog.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { hub } from "#lib/realtime/hub.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	/** `?project=ctr_…`: the mods as that project sees them, its own `.yard/mods` among them (source Project). */
	const projectId = $derived(page.url.searchParams.get("project"));
	const projectName = $derived(projectId ? (session.containers.find((c) => c.id === projectId)?.title ?? "this project") : null);

	const SURFACES = [
		{ value: "all", label: "All" },
		{ value: "sidebar.section", label: "Sidebar" },
		{ value: "project.tab", label: "Project tab" },
		{ value: "doc.block", label: "Doc block" },
		{ value: "agent", label: "Agents" },
	];

	let mods = $state.raw<ModSummary[]>([]);
	let pending = $state.raw<PendingMod[]>([]);
	const org = getOrgState();
	/** The Make a mod dialog while it is open. `?make=` opens it with that text (a chat's "This could be a mod"). */
	let making = $state<MakeModState | null>(null);
	function startMaking(what = "", name = "", forWhom: MakeFor = "workspace"): void {
		const model = new MakeModState(
			{
				workspaceId: workspace.id,
				startChat: (text, title) => session.askNewProject(text, { title, open: false }),
				open: (id) => goto(`${base}/mods/${id}/edit`),
			},
			what,
		);
		model.name = name;
		model.forWhom = forWhom;
		making = model;
	}
	/** `?make=<what>&name=&for=user`: a chat's "This could be a mod" card. */
	$effect(() => {
		const params = page.url.searchParams;
		const what = params.get("make");
		if (what !== null && session.canEdit) untrack(() => startMaking(what, params.get("name") ?? "", params.get("for") === "user" ? "user" : "workspace"));
	});
	let loading = $state(true);
	let error = $state<string | null>(null);
	let surface = $state("all");
	/** The Add from GitHub dialog while it is open: a fresh search each time. */
	let adding = $state<AddFromGitHubState | null>(null);
	/** Reading the project's `.yard/mods` again. */
	let reloading = $state(false);

	const shown = $derived(mods.filter((m) => surface === "all" || (surface === "agent" ? m.surfaces.some((s) => s.startsWith("agent.")) : m.surfaces.includes(surface))));
	const mine = (m: ModSummary) => m.installs.find((i) => i.scope === "user");
	const forWorkspace = (m: ModSummary) => m.installs.find((i) => i.scope === "workspace");

	async function load(): Promise<void> {
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/mods", { params: { path: { ws: workspace.id }, query: projectId ? { project: projectId } : {} } }));
			mods = list.mods;
			pending = list.pending ?? [];
			error = null;
		} catch (err) {
			error = (err as Error).message || "Mods could not load.";
		} finally {
			loading = false;
		}
	}

	/** Yard keeps a project's `.yard/mods` read up to a minute: Reload reads them again now. */
	async function reload(): Promise<void> {
		if (!projectId) return;
		reloading = true;
		try {
			mods = (await unwrap(api.POST("/v1/workspaces/{ws}/mods/reload", { params: { path: { ws: workspace.id }, query: { project: projectId } } }))).mods;
			error = null;
			toasts.show("Read the project's .yard/mods again.");
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
		} finally {
			reloading = false;
		}
	}

	async function turn(mod: ModSummary, scope: "workspace" | "user", enabled: boolean): Promise<void> {
		try {
			const next = await unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/enabled", { params: { path: { ws: workspace.id, mod: mod.id } }, body: { scope, enabled } }));
			mods = mods.map((m) => (m.id === mod.id ? next : m));
			toasts.show(`${mod.name} is ${enabled ? "on" : "off"} ${scope === "user" ? "for you" : "in this workspace"}${enabled ? "" : ". Its data stays"}.`);
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
		}
	}

	$effect(() =>
		hub.subscribe(`ws:${workspace.id}`, (event) => {
			if (event.name === "mods.changed") void load();
		}),
	);
	$effect(() => {
		void workspace.id;
		void projectId;
		void load();
	});
</script>

<svelte:head><title>Mods · {workspace.name} · Yard</title></svelte:head>

<div class="min-h-0 min-w-0 flex-1 overflow-y-auto" data-view="mods" data-scroll>
	<div class="mx-auto flex w-full max-w-[1064px] flex-col gap-6 px-6 pb-16 pt-8 max-sm:px-4 max-sm:pt-4">
		<div class="flex flex-wrap items-center gap-3">
			<h1 class="m-0 text-h1 font-bold max-sm:text-h2">Mods</h1>
			<span class="text-body text-fg-muted">{mods.length}</span>
			<span class="flex-1"></span>
			<Button variant="ghost" size="sm" href="/docs/mods/mods">How mods work</Button>
			{#if session.canEdit}<Button variant="secondary" size="sm" onclick={() => (adding = new AddFromGitHubState(workspace.id))}><Icon name="github" size={16} />Add from GitHub</Button>{/if}
			{#if session.canEdit}<Button variant="primary" size="sm" onclick={() => startMaking()} data-make-mod-open><Icon name="pencil" size={16} />Make a mod</Button>{/if}
		</div>
		<p class="m-0 max-w-[68ch] text-body text-fg-muted">Mods add kinds of things, views, actions and agent rules. Changes to a mod, also an agent's, arrive as drafts: nothing is live before someone approves it. Turning a mod off hides it; its data stays.</p>
		{#if projectName}
			<p class="m-0 flex flex-wrap items-center gap-2 text-small text-fg-muted" data-mods-project>
				As {projectName} sees them, with the mods in its repo's <code>.yard/mods</code>. <a href={`${base}/mods`}>All of the workspace's</a>
				<Button variant="ghost" size="sm" loading={reloading} onclick={() => void reload()} data-mods-reload><Icon name="refresh" size={16} />Reload</Button>
			</p>
		{/if}
		{#if pending.length}
			<section class="flex flex-col gap-2" aria-labelledby="mods-pending" data-mods-pending>
				<h2 id="mods-pending" class="m-0 text-h3 font-semibold">Being made <span class="text-fg-muted">{pending.length}</span></h2>
				<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-card border border-line p-0">
					{#each pending as mod (mod.id)}
						<li data-mod-pending={mod.id}>
							<a href={`${base}/mods/${mod.id}/edit`} class="flex min-w-0 items-center gap-3 px-4 py-3 text-fg no-underline hover:bg-surface-hover">
								<span class="flex size-8 flex-none items-center justify-center rounded-control bg-surface text-fg-muted"><Icon name="pencil" size={16} /></span>
								<span class="flex min-w-0 flex-1 flex-col gap-0.5">
									<span class="flex flex-wrap items-center gap-2"><span class="font-semibold">{mod.name}</span><Status tone={mod.status === "refining" ? "info" : "warn"} label={mod.status === "refining" ? "Sent back" : "Draft to review"} />{#if mod.problems}<Status tone="danger" label={`${mod.problems} problem${mod.problems === 1 ? "" : "s"}`} />{/if}</span>
									<span class="truncate text-small text-fg-muted">{mod.summary}{mod.by ? ` · ${mod.by}` : ""}</span>
								</span>
								<span class="flex-none text-small text-accent-text">Open editor</span>
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
		<div class="max-sm:overflow-x-auto"><Segmented items={SURFACES} value={surface} onchange={(v) => (surface = v)} role="tabs" size="sm" /></div>

		{#if loading}
			<p class="m-0 text-body text-fg-muted">Loading mods…</p>
		{:else if error}
			<p class="m-0 text-body text-danger" role="alert">{error}</p>
		{:else if !shown.length}
			<p class="m-0 text-body text-fg-muted">No mod shows there yet.</p>
		{:else}
			<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-card border border-line p-0" data-mods-list>
				{#each shown as mod (mod.id)}
					<li class="flex items-start gap-4 px-4 py-3 max-sm:flex-col max-sm:gap-2" data-mod-row={mod.id}>
						<a href={`${base}/mods/${mod.id}${mod.home === "project" && mod.projectId ? `?project=${mod.projectId}` : ""}`} class="flex min-w-0 flex-1 items-start gap-3 text-fg no-underline">
							<span class="mt-0.5 flex size-8 flex-none items-center justify-center rounded-control bg-surface text-fg-muted"><Icon name="puzzle" size={16} /></span>
							<span class="flex min-w-0 flex-col gap-1">
								<span class="flex flex-wrap items-center gap-2">
									<span class="font-semibold">{mod.name}</span>
									<span class="text-small text-fg-muted">{mod.version}</span>
									<Tag>{mod.source === "byyard" ? "By Yard" : mod.copiedFrom ? "Copy" : mod.home === "project" ? "Project" : mod.home === "user" ? "Yours" : mod.home === "org" ? "Org" : "Workspace"}</Tag>
									{#if mod.origin}<Tag>{mod.origin.repo}</Tag>{/if}
									{#if mod.openDrafts}<Status tone="warn" label={`${mod.openDrafts} draft${mod.openDrafts === 1 ? "" : "s"}`} />{/if}
									{#if mod.problems.length}<Status tone="danger" label={`${mod.problems.length} problem${mod.problems.length === 1 ? "" : "s"}`} />{/if}
								</span>
								{#if mod.description}<span class="text-small text-fg-muted">{mod.description}</span>{/if}
							</span>
						</a>
						<div class="flex flex-none items-center gap-4 text-small">
							<label class="flex items-center gap-2" title="For everyone in this workspace">
								<span class="text-fg-muted">Workspace</span>
								<Toggle checked={forWorkspace(mod)?.enabled ?? (mod.on && !mine(mod))} label={`${mod.name} in this workspace`} disabled={!session.canEdit || mod.problems.length > 0} onchange={(on) => void turn(mod, "workspace", on)} />
							</label>
							<label class="flex items-center gap-2" title="Only for you, over the workspace's choice">
								<span class="text-fg-muted">Me</span>
								<Toggle checked={mod.on} label={`${mod.name} for me`} disabled={mod.problems.length > 0} onchange={(on) => void turn(mod, "user", on)} />
							</label>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</div>

{#if adding}<AddFromGitHub model={adding} onclose={() => (adding = null)} ondone={() => void load()} />{/if}
{#if making}<MakeModDialog model={making} canOrg={org.isAdmin} onclose={() => (making = null)} />{/if}
