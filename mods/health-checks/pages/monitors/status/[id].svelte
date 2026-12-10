<script lang="ts">
	/* A status page's editor: its components (made of the workspace's flows and cron monitors), maintenance, settings. */
	import { onDestroy, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	/** The address this page is at, read by the page slot (`[id]` in its file name is `params.id`). */
	let { params }: { params: Record<string, string | undefined> } = $props();
	import type { StatusComponent } from "@yard/shared/contract";
	import { COMPONENT_STATE, affectedLabel, overallView } from "@yard/shared/status";
	import { Button, Checkbox, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Icon, IconButton, Menu, MenuDivider, MenuItem, Modal, Select, Spinner, Status, TextArea, TextField, Toggle } from "@yard/shared/ui";
	import { maintenanceStatus, pageStatus, shortDateTime } from "@yard/web/lib/monitors/format.ts";
	import { plural } from "@yard/shared";
	import { viewport } from "@yard/web/lib/state/viewport.svelte.ts";
	import MonitorsRow from "@yard/web/lib/monitors/MonitorsRow.svelte";
	import { StatusPageEditorState } from "@yard/web/lib/monitors/status-page.svelte.ts";
	import { monitorsOf } from "@yard/web/lib/monitors/store.svelte.ts";
	import { useShell } from "@yard/web/lib/workspace/shell.ts";

	const shell = useShell();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const canEdit = $derived(shell.workspace.role !== "viewer");
	const store = $derived(monitorsOf(shell.workspace.id));
	let editor = $state.raw<StatusPageEditorState | null>(null);
	$effect(() => {
		const id = params.id ?? "";
		const ws = shell.workspace.id;
		untrack(() => {
			editor?.destroy();
			editor = new StatusPageEditorState(ws, id, (text, tone) => shell.toast(text, tone));
		});
	});
	onDestroy(() => editor?.destroy());
	$effect(() => untrack(() => shell.setView("monitors")));
	$effect(() => store.use(["flows", "cron"]));

	const statusPage = $derived(editor?.page ?? null);
	const published = $derived(statusPage ? pageStatus(statusPage.published) : null);
	const components = $derived(editor?.components ?? []);
	const overall = $derived(overallView(components));
	/** Names being typed, by component id; saved when the field is left. */
	let names = $state<Record<string, string>>({});
	let moreAnchor = $state<HTMLElement | null>(null);
	let confirmDelete = $state(false);
	let removing = $state<StatusComponent | null>(null);

	const AUTO = [
		{ value: "off", label: "Off", hint: "Only people report incidents." },
		{ value: "draft", label: "Open drafts", hint: "A failing monitor opens a draft incident for your team to publish." },
		{ value: "publish", label: "Open and publish", hint: "A failing monitor opens a published incident and emails subscribers." },
	];

	function members(c: StatusComponent): string {
		const parts = [c.flowIds.length ? plural(c.flowIds.length, "flow") : "", c.cronIds.length ? plural(c.cronIds.length, "cron monitor") : ""].filter(Boolean);
		return parts.length ? parts.join(", ") : "No monitors yet";
	}
	function toggleMember(c: StatusComponent, key: "flowIds" | "cronIds", id: string, on: boolean) {
		const next = on ? [...c[key].filter((x) => x !== id), id] : c[key].filter((x) => x !== id);
		void editor?.patchComponent(c.id, { [key]: next });
	}
	function rename(c: StatusComponent) {
		const name = names[c.id]?.trim();
		if (name && name !== c.name) void editor?.patchComponent(c.id, { name });
		else names = { ...names, [c.id]: c.name };
	}
	async function remove() {
		confirmDelete = false;
		if (await editor?.remove()) void goto(`${base}/monitors?section=status`);
	}
	function setWindowComponent(id: string, on: boolean) {
		if (!editor?.window) return;
		editor.window = { ...editor.window, componentIds: on ? [...editor.window.componentIds.filter((x) => x !== id), id] : editor.window.componentIds.filter((x) => x !== id) };
	}
</script>

<svelte:head><title>{statusPage?.title ?? "Status page"} · Monitors · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="status-page">
	<MonitorsRow {base} phone={viewport.phone} section="status" back>
		{#if statusPage && published}
			<h1 class="m-0 min-w-0 truncate text-body font-semibold">{statusPage.title}</h1>
			<span class="flex-none max-sm:hidden" data-page-status={published.label}><Status label={published.label} tone={published.tone} /></span>
			<span class="ml-auto flex flex-none items-center gap-2">
				{#if statusPage.published}<Button variant="secondary" size="sm" href={statusPage.publicUrl} external class="max-sm:hidden"><Icon name="external" size={16} />View page</Button>{/if}
				{#if canEdit}
					{#if statusPage.published}
						<Button variant="secondary" size="sm" class="max-sm:hidden" onclick={() => editor?.patch({ published: false })}>Unpublish</Button>
					{:else}
						<Button variant="primary" size="sm" onclick={() => editor?.patch({ published: true })}>Publish page</Button>
					{/if}
				{/if}
				<IconButton label="More" onclick={(e) => (moreAnchor = moreAnchor ? null : (e.currentTarget as HTMLElement))}><Icon name="dots" size={18} /></IconButton>
			</span>
		{/if}
	</MonitorsRow>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		{#if !editor || editor.loading}
			<div class="grid h-full place-items-center"><Spinner size={18} /></div>
		{:else if !statusPage}
			<div class="p-6"><EmptyState title={editor.missing ? "This status page is gone" : "The status page could not be read"} size="page">{editor.missing ? "It was deleted, or it is not in this workspace." : "Try again in a moment."}</EmptyState></div>
		{:else}
			<div class="mx-auto grid w-full max-w-[1240px] grid-cols-[minmax(0,1fr)_380px] gap-6 p-6 max-lg:grid-cols-1 max-sm:p-4">
				<div class="flex min-w-0 flex-col gap-6">
					<section class="flex flex-col gap-3 rounded-panel border border-line p-5 max-sm:p-4" data-status-components>
						<div class="flex flex-wrap items-baseline justify-between gap-2">
							<h2 class="m-0 text-h3 font-semibold">Components</h2>
							{#if components.length}<Status label={overall.label} tone={overall.tone} variant="plain" />{/if}
						</div>
						<p class="m-0 text-small text-fg-muted">Each component groups flows and cron monitors of this workspace. It is down when all of them fail, degraded when some do. Only its name is public.</p>
						{#if components.length}
							<ol class="m-0 flex list-none flex-col gap-2 p-0">
								{#each components as c, i (c.id)}
									{@const state = COMPONENT_STATE[c.state]}
									<li class="flex min-w-0 flex-col gap-2 rounded-control border border-line p-3" data-status-component={c.id}>
										<div class="flex min-w-0 flex-wrap items-center gap-2">
											{#if canEdit}
												<TextField class="min-w-[160px] flex-1" size="sm" value={names[c.id] ?? c.name} oninput={(v) => (names = { ...names, [c.id]: v })} onblur={() => rename(c)} onenter={() => rename(c)} />
											{:else}
												<span class="min-w-0 flex-1 truncate text-body font-medium text-fg">{c.name}</span>
											{/if}
											<Status label={state.label} tone={state.tone} />
											{#if canEdit}
												<span class="flex flex-none items-center gap-1">
													<IconButton label="Move up" size={32} variant="bare" disabled={i === 0} onclick={() => editor?.move(c.id, -1)}><Icon name="chevron-up" size={16} /></IconButton>
													<IconButton label="Move down" size={32} variant="bare" disabled={i === components.length - 1} onclick={() => editor?.move(c.id, 1)}><Icon name="chevron-down" size={16} /></IconButton>
													<IconButton label="Remove component" size={32} variant="bare" onclick={() => (removing = c)}><Icon name="trash" size={16} /></IconButton>
												</span>
											{/if}
										</div>
										<details class="group">
											<summary class="flex cursor-pointer list-none items-center gap-1.5 rounded-control text-small text-fg-muted hover:text-fg">
												<Icon name="chevron-right" size={16} class="transition-transform duration-150 group-open:rotate-90" />{members(c)}
											</summary>
											<div class="mt-2 grid grid-cols-2 gap-4 max-md:grid-cols-1">
												<fieldset class="m-0 flex min-w-0 flex-col gap-1 border-none p-0">
													<legend class="mb-1 p-0 text-small font-medium text-fg">Flows</legend>
													{#each store.flows as flow (flow.id)}
														<span class="flex min-w-0 items-center gap-2 text-small text-fg">
															<Checkbox checked={c.flowIds.includes(flow.id)} label={flow.name} disabled={!canEdit} onchange={(on) => toggleMember(c, "flowIds", flow.id, on)} />
															<span class="min-w-0 truncate">{flow.name}</span>
														</span>
													{:else}
														<span class="text-small text-fg-muted">No flows in this workspace.</span>
													{/each}
												</fieldset>
												<fieldset class="m-0 flex min-w-0 flex-col gap-1 border-none p-0">
													<legend class="mb-1 p-0 text-small font-medium text-fg">Cron monitors</legend>
													{#each store.cron as monitor (monitor.id)}
														<span class="flex min-w-0 items-center gap-2 text-small text-fg">
															<Checkbox checked={c.cronIds.includes(monitor.id)} label={monitor.name} disabled={!canEdit} onchange={(on) => toggleMember(c, "cronIds", monitor.id, on)} />
															<span class="min-w-0 truncate">{monitor.name}</span>
														</span>
													{:else}
														<span class="text-small text-fg-muted">No cron monitors in this workspace.</span>
													{/each}
												</fieldset>
											</div>
										</details>
									</li>
								{/each}
							</ol>
						{:else}
							<p class="m-0 text-small text-fg-muted">None yet. Add one for each part of your service people care about, such as "Checkout" or "API".</p>
						{/if}
						{#if canEdit}
							<div class="flex flex-wrap items-end gap-2">
								<TextField class="min-w-[200px] flex-1" size="sm" value={editor.newComponent} placeholder="Sign-in" label="New component" oninput={(v) => (editor!.newComponent = v)} onenter={() => editor?.addComponent()} />
								<Button variant="secondary" size="sm" loading={editor.adding} disabled={!editor.newComponent.trim()} onclick={() => editor?.addComponent()}>Add component</Button>
							</div>
						{/if}
					</section>

					<section class="flex flex-col gap-3 rounded-panel border border-line p-5 max-sm:p-4" data-status-maintenance>
						<div class="flex flex-wrap items-center justify-between gap-2">
							<h2 class="m-0 text-h3 font-semibold">Maintenance</h2>
							{#if canEdit}<Button variant="secondary" size="sm" onclick={() => editor?.openWindow()}>Schedule maintenance</Button>{/if}
						</div>
						{#if editor.maintenance.length}
							<ul class="m-0 flex list-none flex-col p-0">
								{#each editor.maintenance as w (w.id)}
									{@const state = maintenanceStatus(w.state)}
									<li class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-line py-3 last:border-b-0" data-maintenance={w.id}>
										<div class="flex min-w-[200px] flex-1 flex-col gap-0.5">
											<span class="break-words text-body font-medium text-fg">{w.title}</span>
											<span class="text-small text-fg-muted">{shortDateTime(w.startsAt)} to {shortDateTime(w.endsAt)}. {w.componentIds.length ? `Affects ${affectedLabel(w.componentIds, components)}` : "The whole page"}</span>
										</div>
										<Status label={state.label} tone={state.tone} />
										{#if canEdit}
											<span class="flex flex-none gap-1">
												{#if w.state !== "completed"}<Button variant="ghost" size="sm" onclick={() => editor?.openWindow(w)}>Edit</Button>{/if}
												<Button variant="ghost" size="sm" onclick={() => editor?.removeWindow(w.id)}>Delete</Button>
											</span>
										{/if}
									</li>
								{/each}
							</ul>
						{:else}
							<p class="m-0 text-small text-fg-muted">None scheduled. During a window its components show as under maintenance, and subscribers hear when it starts and ends.</p>
						{/if}
					</section>
				</div>

				<aside class="flex min-w-0 flex-col gap-6">
					<section class="flex flex-col gap-3 rounded-panel border border-line p-5 max-sm:p-4" data-status-details>
						<h2 class="m-0 text-h3 font-semibold">Details</h2>
						{#if canEdit}
							<TextField label="Title" value={editor.title} oninput={(v) => (editor!.title = v)} />
							<TextArea label="Description" value={editor.description} rows={3} placeholder="Shown under the title on the public page." oninput={(v) => (editor!.description = v)} />
							<TextField label="Address" value={editor.slug} mono prefix="/status/" error={editor.detailsError} oninput={(v) => (editor!.slug = v.toLowerCase())} />
							<div class="flex flex-wrap gap-2">
								<Button variant="secondary" size="sm" loading={editor.savingDetails} disabled={!editor.dirty || !editor.title.trim()} onclick={() => editor?.saveDetails()}>Save details</Button>
								{#if editor.dirty}<Button variant="ghost" size="sm" onclick={() => editor?.resetDetails()}>Discard</Button>{/if}
							</div>
						{:else}
							<p class="m-0 whitespace-pre-line text-body text-fg">{statusPage.description || "No description."}</p>
						{/if}
						<p class="m-0 break-all text-small text-fg-muted">
							Public address:
							{#if statusPage.published}<a href={statusPage.publicUrl} target="_blank" rel="noopener noreferrer" class="font-mono text-accent-text" data-public-url>{statusPage.publicUrl}</a>{:else}<span class="font-mono">{statusPage.publicUrl}</span>, answers once the page is published.{/if}
						</p>
					</section>

					<section class="flex flex-col gap-4 rounded-panel border border-line p-5 max-sm:p-4" data-status-settings>
						<h2 class="m-0 text-h3 font-semibold">Settings</h2>
						<div class="flex items-start gap-3">
							<Toggle checked={statusPage.published} label="Published" disabled={!canEdit} onchange={(v) => editor?.patch({ published: v })} />
							<span class="flex flex-col gap-0.5 text-small"><span class="font-medium text-fg">Published</span><span class="text-fg-muted">{statusPage.published ? "Anyone with the address can read it." : "Only your team sees it; the address answers not found."}</span></span>
						</div>
						<div class="flex items-start gap-3">
							<Toggle checked={statusPage.subscriptionsEnabled} label="Email subscriptions" disabled={!canEdit} onchange={(v) => editor?.patch({ subscriptionsEnabled: v })} />
							<span class="flex flex-col gap-0.5 text-small"><span class="font-medium text-fg">Email subscriptions</span><span class="text-fg-muted">Readers can subscribe to incident and maintenance updates.</span></span>
						</div>
						<Select label="Incidents from failing monitors" value={statusPage.autoIncidentMode} options={AUTO} full disabled={!canEdit} onchange={(v) => editor?.patch({ autoIncidentMode: v as "off" | "draft" | "publish" })} />
						<span class="-mt-2 text-small text-fg-muted">{AUTO.find((a) => a.value === statusPage.autoIncidentMode)?.hint}</span>
					</section>

					<section class="flex flex-col gap-2 rounded-panel border border-line p-5 max-sm:p-4" data-status-subscribers>
						<div class="flex flex-wrap items-baseline justify-between gap-2">
							<h2 class="m-0 text-h3 font-semibold">Subscribers</h2>
							<span class="text-small text-fg-muted">{plural(statusPage.subscribers, "confirmed", "confirmed")}</span>
						</div>
						{#if editor.subscribers.length}
							<ul class="m-0 flex list-none flex-col p-0">
								{#each editor.subscribers.slice(0, 50) as s (s.id)}
									<li class="flex min-w-0 items-center gap-3 border-b border-line py-2 last:border-b-0">
										<span class="min-w-0 flex-1 truncate text-small text-fg">{s.email}</span>
										<Status label={s.confirmed ? "Confirmed" : "Waiting"} tone={s.confirmed ? "ok" : "neutral"} variant="plain" />
									</li>
								{/each}
							</ul>
							{#if editor.subscribers.length > 50}<span class="text-small text-fg-muted">And {editor.subscribers.length - 50} more.</span>{/if}
						{:else}
							<p class="m-0 text-small text-fg-muted">{statusPage.subscriptionsEnabled ? "None yet." : "Subscriptions are off."}</p>
						{/if}
					</section>
				</aside>
			</div>
		{/if}
	</div>
</div>

{#if moreAnchor && statusPage}
	<Menu anchor={moreAnchor} placement="bottom-end" width={240} label="Status page" onclose={() => (moreAnchor = null)}>
		<MenuItem onselect={() => void goto(`${base}/monitors?section=incidents`)}>Incidents</MenuItem>
		{#if statusPage.published}<MenuItem onselect={() => window.open(statusPage.publicUrl, "_blank", "noopener")}>View public page</MenuItem>{/if}
		{#if canEdit}
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => (confirmDelete = true)}>Delete status page…</MenuItem>
		{/if}
	</Menu>
{/if}
{#if confirmDelete && statusPage}
	<ConfirmDialog title={`Delete "${statusPage.title}"?`} body="Its incidents, maintenance windows and subscribers go with it, and its address stops answering." confirmLabel="Delete status page" tone="danger" onconfirm={remove} oncancel={() => (confirmDelete = false)} />
{/if}
{#if removing}
	<ConfirmDialog title={`Remove "${removing.name}"?`} body="It leaves the page with its history. Its flows and cron monitors keep running." confirmLabel="Remove component" tone="danger" onconfirm={() => { const id = removing!.id; removing = null; void editor?.removeComponent(id); }} oncancel={() => (removing = null)} />
{/if}
{#if editor?.window}
	{@const w = editor.window}
	<Modal width={560} label={w.id ? "Change maintenance" : "Schedule maintenance"} sheet onclose={() => editor?.closeWindow()} data-maintenance-dialog="">
		<DialogHeader title={w.id ? "Change maintenance" : "Schedule maintenance"} description="Shown on the page ahead of time; subscribers hear when it starts and ends. Times are in your time zone." />
		<DialogBody>
			<TextField label="Title" value={w.title} placeholder="Database upgrade" autofocus oninput={(v) => (editor!.window = { ...w, title: v })} />
			<TextArea label="Details" value={w.body} rows={3} placeholder="Checkout may be slow for a few minutes." oninput={(v) => (editor!.window = { ...w, body: v })} />
			<div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
				<label class="flex flex-col gap-1.5 text-small text-fg">
					<span class="font-medium">Starts</span>
					<input type="datetime-local" class="h-10 min-w-0 rounded-control border border-gray-9 bg-surface px-3 text-body text-fg" value={w.startsAt} oninput={(e) => (editor!.window = { ...w, startsAt: e.currentTarget.value })} />
				</label>
				<label class="flex flex-col gap-1.5 text-small text-fg">
					<span class="font-medium">Ends</span>
					<input type="datetime-local" class="h-10 min-w-0 rounded-control border border-gray-9 bg-surface px-3 text-body text-fg" value={w.endsAt} oninput={(e) => (editor!.window = { ...w, endsAt: e.currentTarget.value })} />
				</label>
			</div>
			{#if components.length}
				<fieldset class="m-0 flex flex-col gap-1 border-none p-0">
					<legend class="mb-1 p-0 text-small font-medium text-fg">Components</legend>
					{#each components as c (c.id)}
						<span class="flex min-w-0 items-center gap-2 text-small text-fg">
							<Checkbox checked={w.componentIds.includes(c.id)} label={c.name} onchange={(on) => setWindowComponent(c.id, on)} />
							<span class="min-w-0 truncate">{c.name}</span>
						</span>
					{/each}
					<span class="text-small text-fg-muted">None chosen: the whole page.</span>
				</fieldset>
			{/if}
			{#if editor.windowError}<span class="text-small text-danger-text" role="alert">{editor.windowError}</span>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => editor?.closeWindow()}>Cancel</Button>
			<Button variant="primary" loading={editor.savingWindow} disabled={!w.title.trim()} onclick={() => editor?.saveWindow()}>{w.id ? "Save maintenance" : "Schedule maintenance"}</Button>
		</DialogFooter>
	</Modal>
{/if}
