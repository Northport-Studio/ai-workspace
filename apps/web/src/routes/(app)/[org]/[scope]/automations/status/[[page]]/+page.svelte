<script lang="ts">
	/*
	 * Automations → Status (A63): `/[org]/[scope]/automations/status/[page]` lists the project's status pages and
	 * edits the open one: its components made of health checks and heartbeats (automations with a `health` block),
	 * maintenance, subscribers, and its incidents with their timeline and postmortem (`?incident=`). The page makes
	 * the systems (`#lib/status/status-pages.svelte.ts`, `#lib/incidents/incidents.svelte.ts`) and hands their fields
	 * to the stateless views. The public page stays at `/status/<slug>`.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { IncidentImpact } from "@yard/shared/contract";
	import { IMPACT, INCIDENT_STATUS } from "@yard/shared/status";
	import { Badge, Button, Checkbox, ConfirmDialog, EmptyState, Icon, PageShell, Segmented, Switch, TextArea, TextField } from "@yard/shared/ui";
	import IncidentTimeline from "#lib/incidents/IncidentTimeline.svelte";
	import PostmortemEditor from "#lib/incidents/PostmortemEditor.svelte";
	import { IncidentsState } from "#lib/incidents/incidents.svelte.ts";
	import StatusPageEditor from "#lib/status/StatusPageEditor.svelte";
	import StatusPagesList from "#lib/status/StatusPagesList.svelte";
	import { badgeTone, shortTime } from "#lib/status/look.ts";
	import { StatusPagesState } from "#lib/status/status-pages.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const org = getOrgState();
	const scope = $derived(page.params.scope ?? "all");
	const pageId = $derived(page.params.page ?? null);
	const incidentId = $derived(page.url.searchParams.get("incident"));
	const base = $derived(`/${page.params.org}/${scope}/automations`);
	const notify = (text: string, tone: "default" | "error" = "default") => toasts.show(text, tone);

	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const status = new StatusPagesState(() => project?.id ?? null, notify);
	const incidents = new IncidentsState(() => pageId, notify);
	// ui-state: which component's members are being picked, and whether delete is being confirmed
	let picking = $state<string | null>(null);
	let deleting = $state(false);

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (scopes.loaded && project) void status.load();
	});
	$effect(() => {
		const id = pageId;
		if (!status.loaded) return;
		if (!id && status.pages[0]) return void goto(`${base}/status/${status.pages[0].id}`, { replaceState: true });
		void status.open(id);
		void incidents.load();
	});
	$effect(() => {
		void incidents.select(incidentId);
	});

	const TABS = [
		{ value: "list", label: "Automations", icon: "workflow" as const },
		{ value: "health", label: "Health", icon: "activity" as const },
		{ value: "status", label: "Status", icon: "signal" as const },
	];
	const setTab = (value: string) => void goto(value === "status" ? `${base}/status` : value === "health" ? `${base}?tab=health` : base);
	const openIncident = (id: string | null) => void goto(`${base}/status/${pageId}${id ? `?incident=${id}` : ""}`, { replaceState: true });
	const componentNames = $derived(Object.fromEntries(status.components.map((c) => [c.id, c.name])));
	const IMPACTS = (Object.keys(IMPACT) as IncidentImpact[]).map((value) => ({ value, label: IMPACT[value].label }));

	async function create() {
		const id = await status.create();
		if (id) void goto(`${base}/status/${id}`);
	}
	async function remove() {
		deleting = false;
		if (await status.remove()) void goto(`${base}/status`, { replaceState: true });
	}
	async function report() {
		const id = await incidents.report();
		if (id) openIncident(id);
	}
</script>

<svelte:head><title>Status · Automations · Yard</title></svelte:head>

<PageShell title="Automations">
	{#snippet actions()}
		<Segmented items={TABS} value="status" onchange={setTab} size="sm" role="tabs" label="View" />
	{/snippet}

	{#if scopes.error}
		<EmptyState title="The projects could not be read" icon="triangle-alert">{scopes.error}</EmptyState>
	{:else if scopes.loaded && !project}
		<EmptyState title="Pick a project" icon="signal">Status pages belong to a project. Open a project to see its status pages.</EmptyState>
	{:else}
		<div class="status-grid" data-automations-status>
			<StatusPagesList pages={status.pages} selected={pageId} loading={!status.loaded} error={status.error} newTitle={status.newTitle} busy={status.busy === "create"} onselect={(id) => void goto(`${base}/status/${id}`)} ontitle={(t) => (status.newTitle = t)} oncreate={() => void create()} />

			<div class="main">
				{#if status.pageError}
					<div class="p-alert danger" role="alert"><Icon name="triangle-alert" class="p-i" /><div class="p-alert-body"><div class="p-alert-title">{status.pageError}</div></div></div>
				{:else if status.page}
					<StatusPageEditor
						page={status.page}
						components={status.components}
						members={status.members}
						unplaced={status.plan.reduce((n, g) => n + g.members.length, 0)}
						maintenance={status.maintenance}
						subscribers={status.subscribers}
						newComponent={status.newComponent}
						window={status.window}
						windowError={status.windowError}
						busy={status.busy}
						{picking}
						onpatch={(body) => void status.patch(body)}
						oncomponentname={(name) => (status.newComponent = name)}
						onaddcomponent={() => void status.addComponent()}
						onaddhealth={() => void status.addHealthChecks()}
						onpick={(id) => (picking = id)}
						ontogglemember={(c, m) => void status.toggleMember(c, m)}
						onmove={(id, by) => void status.move(id, by)}
						onremovecomponent={(id) => void status.removeComponent(id)}
						onopenwindow={(m) => status.openWindow(m)}
						oneditwindow={(patch) => status.editWindow(patch)}
						onsavewindow={() => void status.saveWindow()}
						onclosewindow={() => status.closeWindow()}
						onremovewindow={(id) => void status.removeWindow(id)}
						onremovesubscriber={(id) => void status.removeSubscriber(id)}
						onremove={() => (deleting = true)}
					/>

					<div class="p-card" data-status-incidents>
						<div class="p-card-head">
							<Icon name="megaphone" class="p-i" /><span class="p-h4">Incidents</span>
							{#if !incidents.form}<Button size="sm" icon="plus" onclick={() => incidents.openForm()}>Report incident</Button>{/if}
						</div>
						{#if incidents.form}
							{@const f = incidents.form}
							<div class="p-card-body p-vstack" data-incident-form>
								<TextField value={f.title} label="Title" size="sm" placeholder="Checkout is failing for some customers" oninput={(title) => incidents.editForm({ title })} />
								<TextArea value={f.body} label="First update" rows={3} placeholder="What you know so far. Shown on the page." oninput={(body) => incidents.editForm({ body })} />
								<div class="p-hstack wrap"><span class="p-label">Impact</span><Segmented items={IMPACTS} value={f.impact} onchange={(v) => incidents.editForm({ impact: v as IncidentImpact })} size="sm" role="radio" label="Impact" /></div>
								{#if status.components.length}
									<div class="p-hstack wrap">
										<span class="p-label">Affects</span>
										{#each status.components as c (c.id)}
											<Checkbox checked={f.componentIds.includes(c.id)} label={c.name} onchange={(on) => incidents.editForm({ componentIds: on ? [...f.componentIds, c.id] : f.componentIds.filter((id) => id !== c.id) })} /><span>{c.name}</span>
										{/each}
									</div>
								{/if}
								<div class="p-hstack"><Switch checked={f.published} label="Publish now" onchange={(published) => incidents.editForm({ published })} /><span class="p-c3">{f.published ? "On the page now; subscribers are emailed" : "A draft until you publish it"}</span></div>
								<div class="p-hstack">
									<Button size="sm" variant="primary" disabled={!f.title.trim() || !f.body.trim()} loading={incidents.busy === "report"} onclick={() => void report()}>Report</Button>
									<Button size="sm" variant="ghost" onclick={() => incidents.closeForm()}>Cancel</Button>
								</div>
							</div>
						{/if}
						{#if incidents.error}
							<div class="p-card-body"><div class="p-alert danger" role="alert"><Icon name="triangle-alert" class="p-i" /><div class="p-alert-body"><div class="p-alert-title">{incidents.error}</div></div></div></div>
						{:else if !incidents.incidents.length && !incidents.form}
							<div class="p-card-body p-c3">No incidents. Report one here, or let failing health checks open one.</div>
						{:else}
							<div class="p-list lined">
								{#each [...incidents.open, ...incidents.resolved] as i (i.id)}
									<button type="button" class="p-row tall" class:is-selected={i.id === incidentId} data-incident-row={i.id} onclick={() => openIncident(i.id === incidentId ? null : i.id)}>
										<span class="p-row-main">
											<span class="p-row-title">{i.title}</span>
											<span class="p-row-sub">Started {shortTime(i.startedAt)}{i.autoCreated ? " · opened by health checks" : ""}</span>
										</span>
										{#if !i.published}<Badge tone="outline">Draft</Badge>{/if}
										<Badge tone={badgeTone(INCIDENT_STATUS[i.status].tone)}>{INCIDENT_STATUS[i.status].label}</Badge>
									</button>
								{/each}
							</div>
						{/if}
					</div>

					{#if incidents.incident && incidents.incident.id === incidentId}
						<IncidentTimeline incident={incidents.incident} {componentNames} update={incidents.update} busy={incidents.busy} onupdate={(patch) => incidents.editUpdate(patch)} onpost={() => void incidents.postUpdate()} onpublish={(on) => void incidents.publish(on)} onclose={() => openIncident(null)} draft={incidents.draft} draftEdit={incidents.draftEdit} ondraft={() => void incidents.draftUpdate()} onaccept={() => void incidents.acceptDraft()} oneditdraft={() => incidents.editDraft()} ondraftchange={(patch) => incidents.changeDraft(patch)} ondiscard={() => void incidents.discardDraft()} />
						{#if incidents.postmortem}
							<PostmortemEditor value={incidents.pm} published={incidents.postmortem.published} dirty={incidents.pmDirty} busy={incidents.busy === "pm"} updatedAt={incidents.postmortem.updatedAt} onchange={(next) => incidents.editPostmortem(next)} onsave={() => void incidents.savePostmortem()} onpublish={() => void incidents.publishPostmortem()} onunpublish={() => void incidents.unpublishPostmortem()} />
						{/if}
					{/if}
				{:else if status.loaded && !status.pages.length}
					<EmptyState title="Make a status page" icon="signal">Give it a title on the left. Then add health checks: each automation with a <span class="p-mono">health</span> step becomes a component, grouped by the component it names.</EmptyState>
				{/if}
			</div>
		</div>
	{/if}
</PageShell>

{#if deleting && status.page}
	<ConfirmDialog title={`Delete ${status.page.title}?`} body="The public page, its incidents, maintenance and subscribers are deleted. Health checks and automations are not touched." confirmLabel="Delete page" tone="danger" busy={status.busy === "remove"} onconfirm={() => void remove()} oncancel={() => (deleting = false)} />
{/if}

<style>
	.status-grid {
		display: grid;
		grid-template-columns: 300px minmax(0, 1fr);
		gap: var(--s3);
		align-items: start;
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		min-width: 0;
	}
	.wrap {
		flex-wrap: wrap;
	}
	button.p-row {
		width: 100%;
		border: 0;
		background: transparent;
		text-align: left;
		font: inherit;
		color: inherit;
		cursor: pointer;
	}
	@media (max-width: 900px) {
		.status-grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
