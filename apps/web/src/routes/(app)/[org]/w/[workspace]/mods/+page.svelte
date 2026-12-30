<script lang="ts">
	/*
	 * Mods: every mod this workspace can see (By Yard's, the org's, the workspace's and the person's own), as a list
	 * beside a panel for the selected one (`?mod=<id>`). The header says how many are on and off and switches between
	 * all, the ones everyone shares and the person's own; chips filter by kind (Navigation, Pages, Blocks…). Each row
	 * has one switch, for the level its on/off is decided at; the panel has the other. Make a mod starts one with an
	 * agent; mods still being made are listed apart and open in the editor. Logic: `#lib/mods/list/`. docs/public/mods/.
	 */
	import { Button, Icon, Segmented, Status } from "@yard/shared/ui";
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { goto } from "$app/navigation";
	import { api, unwrap } from "#lib/api.ts";
	import AskModAi from "#lib/mods/AskModAi.svelte";
	import MakeModDialog from "#lib/mods/MakeModDialog.svelte";
	import { MakeModState, type CopySource, type MakeFor, type MakeHow } from "#lib/mods/make-mod-dialog.svelte.ts";
	import { changeModMessage } from "#lib/mods/make-mod.ts";
	import { startModProject } from "#lib/mods/mod-project.ts";
	import ModRow from "#lib/mods/list/ModRow.svelte";
	import ModPanel from "#lib/mods/list/ModPanel.svelte";
	import ModSwitchAskDialog from "#lib/mods/ModSwitchAskDialog.svelte";
	import { ModsListState } from "#lib/mods/list/mods-list.svelte.ts";
	import type { ModLevel, ModScope } from "#lib/mods/list/mods-list.ts";
	import type { ModSummary } from "@yard/shared/contract";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { hub } from "#lib/realtime/hub.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	const org = getOrgState();
	/** `?project=ctr_…`: the mods as that project sees them, its own `.yard/mods` among them (source Project). */
	const projectId = $derived(page.url.searchParams.get("project"));
	const projectName = $derived(projectId ? (session.containers.find((c) => c.id === projectId)?.title ?? "this project") : null);
	const projectTitle = (mod: ModSummary) => (mod.projectId ? (session.containers.find((c) => c.id === mod.projectId)?.title ?? null) : null);

	const list = $derived(new ModsListState(workspace.id, projectId));
	const orgName = $derived(org.org?.name ?? workspace.name);
	const SCOPES = $derived([
		{ value: "all", label: "All" },
		{ value: "shared", label: orgName, title: `On or off for everyone in ${workspace.name}` },
		{ value: "me", label: "Just me", title: "Your own mods, and the ones you switched for yourself" },
		{ value: "catalog", label: "Catalog", title: "Mods to add from GitHub" },
	]);

	/** `?mod=<id>`: the mod in the panel. On a wide screen the first one shows when none is picked. */
	const picked = $derived(page.url.searchParams.get("mod"));
	const selected = $derived(list.find(picked) ?? list.sections.builtIn[0] ?? list.sections.added[0] ?? null);
	function select(id: string | null): void {
		const url = new URL(page.url.href);
		if (id) url.searchParams.set("mod", id);
		else url.searchParams.delete("mod");
		void goto(`${url.pathname}${url.search}`, { replaceState: true });
	}
	function scopeTo(value: string): void {
		if (value === "catalog") void goto(`${base}/mods/add`);
		else list.setScope(value as ModScope);
	}
	const turn = (mod: ModSummary, scope: ModLevel, on: boolean) => void list.turn(mod, scope, on);

	/** The Make a mod dialog while it is open. `?make=` opens it with that text (a chat's "This could be a mod"). */
	let making = $state<MakeModState | null>(null); // ui-state: the dialog is open
	function startMaking(what = "", name = "", forWhom: MakeFor = "workspace", how: MakeHow = "chat", copyOf: CopySource | null = null): void {
		const model = new MakeModState(
			{
				workspaceId: workspace.id,
				startChat: (text, title) => session.askNewProject(text, { title, open: false }),
				startProject: (id, instructions) => startModProject(session, id, instructions),
				open: (id) => goto(`${base}/mods/${id}/edit`),
			},
			what,
		);
		model.name = name;
		model.forWhom = forWhom;
		model.how = how;
		model.copyOf = copyOf;
		making = model;
	}

	/** "Change it with AI" on a mod: its editor with the question asked there, or a project for it. */
	async function changeWithAi(mod: ModSummary, text: string, how: MakeHow): Promise<unknown> {
		if (how === "project") return startModProject(session, mod.id, changeModMessage(mod.id, text));
		return goto(`${base}/mods/${mod.id}/edit?ask=${encodeURIComponent(text)}`);
	}

	/** "Copy as a new mod": the dialog, starting from the mod's files. */
	async function copy(mod: ModSummary): Promise<void> {
		try {
			const detail = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}", { params: { path: { ws: workspace.id, mod: mod.id } } }));
			startMaking("", "", "workspace", "chat", { id: mod.id, name: mod.name, files: detail.files });
		} catch (err) {
			session.toast((err as Error).message || "The mod's files could not be read.", "error");
		}
	}
	/** `?make=<what>&name=&for=user`: a chat's "This could be a mod" card. */
	$effect(() => {
		const params = page.url.searchParams;
		const what = params.get("make");
		if (what !== null && session.canEdit) untrack(() => startMaking(what, params.get("name") ?? "", params.get("for") === "user" ? "user" : "workspace"));
	});

	$effect(() => {
		const model = list;
		void model.load();
		return hub.subscribe(`ws:${model.workspaceId}`, (event) => {
			if (event.name === "mods.changed") void model.load();
		});
	});
</script>

<svelte:head><title>Mods · {workspace.name} · Yard</title></svelte:head>

{#snippet rows(mods: ModSummary[])}
	<ul class="m-0 flex list-none flex-col divide-y divide-line p-0">
		{#each mods as mod (mod.id)}
			<ModRow {mod} selected={selected?.id === mod.id} canEdit={session.canEdit} projectName={projectTitle(mod)} onselect={() => select(mod.id)} onturn={(scope, on) => turn(mod, scope, on)} />
		{/each}
	</ul>
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="mods">
	<header class="flex flex-none flex-wrap items-center gap-3 border-b border-line px-5 py-3 max-sm:px-4">
		<h1 class="m-0 text-h3 font-bold">Mods</h1>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-mods-count>{list.counts.on} on · {list.counts.off} off</span>
		<div class="max-sm:order-last max-sm:w-full max-sm:overflow-x-auto"><Segmented items={SCOPES} value={list.scope} onchange={scopeTo} role="tabs" size="sm" label="Whose mods" /></div>
		<span class="flex-1"></span>
		<Button variant="ghost" size="sm" href="/docs/mods/mods">How mods work</Button>
		{#if session.canEdit}<Button variant="secondary" size="sm" href={`${base}/mods/add`} data-mods-add><Icon name="github" size={16} />Add from GitHub</Button>{/if}
		{#if session.canEdit}<Button variant="primary" size="sm" onclick={() => startMaking()} data-make-mod-open><Icon name="pencil" size={16} />Make a mod</Button>{/if}
	</header>

	<div class="flex min-h-0 flex-1">
		<div class="min-h-0 min-w-0 flex-1 overflow-y-auto" data-scroll>
			<div class="mx-auto flex w-full max-w-[880px] flex-col gap-5 px-6 pb-16 pt-5 max-sm:px-4">
				<div class="flex items-center gap-4 rounded-(--r-3) border border-line px-4 py-3 max-sm:flex-col max-sm:items-start" data-mods-basic>
					<p class="m-0 flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)"><b class="text-fg">Everything in Yard is a mod</b>, even the sidebar and the composer. All are on unless you switch them off. Switch them off one by one to get back to a plain chat; your data stays.</p>
					<Button variant="secondary" size="sm" onclick={() => (list.offOnly = !list.offOnly)} data-mods-off>{list.offOnly ? "Show all" : "Show what's off"}</Button>
				</div>

				{#if session.canEdit}
					<AskModAi label="Make a mod with AI" placeholder="Say what it should do: a card for Stripe payouts in chats, a Linear sync, a checklist before every release…" onchat={(text) => startMaking(text)} onproject={(text) => startMaking(text, "", "workspace", "project")} />
				{/if}

				{#if projectName}
					<p class="m-0 flex flex-wrap items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-mods-project>
						As {projectName} sees them, with the mods in its repo's <code>.yard/mods</code>. <a href={`${base}/mods`}>All of the workspace's</a>
						<Button variant="ghost" size="sm" loading={list.reloading} onclick={() => void list.reload()} data-mods-reload><Icon name="refresh-cw" size={16} />Reload</Button>
					</p>
				{/if}

				<div class="flex flex-wrap gap-2" role="group" aria-label="Kinds" data-mods-kinds>
					{#each list.chips as chip (chip.id)}
						{@const on = list.kind === chip.id}
						<button type="button" class="inline-flex h-8 items-center rounded-(--r-2) border px-3 text-(length:--text-sm)/(--lh) {on ? 'border-fg bg-fg text-bg' : 'border-line bg-bg text-(--text-2) hover:bg-(--hover)'}" aria-pressed={on} onclick={() => list.setKind(chip.id)} data-mods-kind={chip.id}>
							{chip.label}{#if chip.id === "all"}&nbsp;{chip.count}{/if}
						</button>
					{/each}
				</div>

				{#if list.pending.length}
					<section class="flex flex-col gap-1" aria-labelledby="mods-pending" data-mods-pending>
						<h2 id="mods-pending" class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Being made · {list.pending.length}</h2>
						<ul class="m-0 flex list-none flex-col divide-y divide-line p-0">
							{#each list.pending as mod (mod.id)}
								<li data-mod-pending={mod.id}>
									<a href={`${base}/mods/${mod.id}/edit`} class="flex min-w-0 items-center gap-3 rounded-(--r-2) px-3 py-2.5 text-fg no-underline hover:bg-(--hover)">
										<span class="flex size-8 flex-none items-center justify-center rounded-(--r-2) border border-line text-(--text-2)"><Icon name="pencil" size={16} /></span>
										<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh)"><span class="font-semibold">{mod.name}</span><span class="text-(--text-2)"> · {mod.summary}{mod.by ? ` · ${mod.by}` : ""}</span></span>
										<Status tone={mod.status === "refining" ? "info" : "warn"} label={mod.status === "refining" ? "Sent back" : "Draft to review"} />
										{#if mod.problems}<Status tone="danger" label={`${mod.problems} problem${mod.problems === 1 ? "" : "s"}`} />{/if}
										<span class="flex-none text-(length:--text-sm)/(--lh) text-accent-text">Open editor</span>
									</a>
								</li>
							{/each}
						</ul>
					</section>
				{/if}

				{#if list.loading}
					<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">Loading mods…</p>
				{:else if list.error}
					<p class="m-0 text-(length:--text-md)/(--lh) text-danger" role="alert">{list.error}</p>
				{:else if !list.shown.length}
					<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">{list.offOnly ? "Nothing here is off." : "No mod here yet."}</p>
				{:else}
					{@const sections = list.sections}
					{#if sections.builtIn.length}
						<section class="flex flex-col gap-1" aria-labelledby="mods-builtin" data-mods-builtin>
							<h2 id="mods-builtin" class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Built into Yard · made with the same parts as yours</h2>
							{@render rows(sections.builtIn)}
							{#if sections.hidden.length}
								<button type="button" class="border-t border-line bg-transparent px-3 py-2.5 text-left text-(length:--text-sm)/(--lh) text-(--text-2) hover:text-fg" onclick={() => (list.allBuiltIn = true)} data-mods-more>
									+ {sections.hidden.length} more built in: {sections.hidden.slice(0, 7).map((m) => m.name).join(", ")}{sections.hidden.length > 7 ? "…" : ""}
								</button>
							{/if}
						</section>
					{/if}
					{#if sections.added.length}
						<section class="flex flex-col gap-1" aria-labelledby="mods-added" data-mods-added>
							<h2 id="mods-added" class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Added</h2>
							{@render rows(sections.added)}
						</section>
					{/if}
				{/if}
			</div>
		</div>

		{#if selected}
			<!-- Beside the list on a wide screen; on a narrow one a sheet over it, only once a row is picked. -->
			{#if picked}<button type="button" class="fixed inset-0 z-30 bg-scrim lg:hidden" aria-label="Close" onclick={() => select(null)}></button>{/if}
			{@const mod = selected}
			<aside
				class="min-h-0 w-[380px] flex-none overflow-y-auto border-l border-line bg-bg max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-40 max-lg:max-h-[85vh] max-lg:w-full max-lg:rounded-t-(--r-3) max-lg:border-l-0 max-lg:border-t max-lg:shadow-overlay {picked ? '' : 'max-lg:hidden'}"
				aria-label={`${selected.name}`}
				data-mods-panel
			>
				<ModPanel {mod} {base} canEdit={session.canEdit} workspaceName={workspace.name} onturn={(scope, on) => turn(mod, scope, on)} onclose={() => select(null)} onask={(text, how) => changeWithAi(mod, text, how)} oncopy={() => void copy(mod)} />
			</aside>
		{/if}
	</div>
</div>

{#if making}<MakeModDialog model={making} canOrg={org.isAdmin} onclose={() => (making = null)} />{/if}
<ModSwitchAskDialog ask={list.ask} />
