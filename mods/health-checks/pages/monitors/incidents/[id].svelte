<script lang="ts">
	/* An incident: its timeline of updates, its details, the postmortem, and AI drafts shown next to their evidence. */
	import { onDestroy, untrack } from "svelte";
	import { copyText } from "@yard/web/lib/format/nav.ts";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	/** The address this page is at, read by the page slot (`[id]` in its file name is `params.id`). */
	let { params }: { params: Record<string, string | undefined> } = $props();
	import type { IncidentStatus } from "@yard/shared/contract";
	import { formatDuration, IMPACT, INCIDENT_STATUS } from "@yard/shared/status";
	import { Banner, Button, Checkbox, ConfirmDialog, DraftReview, EmptyState, Icon, IconButton, IncidentTimeline, Menu, MenuDivider, MenuItem, PostmortemEditor, Select, Spinner, Status, TextArea, TextField, Toggle } from "@yard/shared/ui";
	import { shortDateTime } from "@yard/web/lib/monitors/format.ts";
	import { IncidentState } from "../../../lib/incident.svelte.ts";
	import { viewport } from "@yard/web/lib/state/viewport.svelte.ts";
	import MonitorsRow from "../../../lib/MonitorsRow.svelte";
	import { useShell } from "@yard/web/lib/workspace/shell.ts";
	import { relativeTime } from "@yard/web/lib/workspace/time.ts";

	const shell = useShell();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const canEdit = $derived(shell.workspace.role !== "viewer");
	let inc = $state.raw<IncidentState | null>(null);
	$effect(() => {
		const id = params.id ?? "";
		const ws = shell.workspace.id;
		untrack(() => {
			inc?.destroy();
			inc = new IncidentState(ws, id, (text, tone) => shell.toast(text, tone));
		});
	});
	onDestroy(() => inc?.destroy());
	$effect(() => untrack(() => shell.setView("monitors")));

	const incident = $derived(inc?.incident ?? null);
	const word = $derived(incident ? INCIDENT_STATUS[incident.status] : null);
	const components = $derived([...(inc?.statusPage?.components ?? [])].sort((a, b) => a.position - b.position));
	const proposed = $derived(!!incident?.resolveProposedAt && incident.status !== "resolved");
	const openDraft = $derived(inc?.openDraft ? inc.draft(inc.openDraft) : null);
	const STATUS_OPTIONS = Object.entries(INCIDENT_STATUS).map(([value, v]) => ({ value, label: v.label }));
	const IMPACT_OPTIONS = Object.entries(IMPACT).map(([value, v]) => ({ value, label: v.label }));
	const DRAFT_WORD = { pending: "Writing", ready: "Needs review", reviewed: "Reviewed", applied: "Applied", error: "Failed", discarded: "Discarded" } as const;
	let moreAnchor = $state<HTMLElement | null>(null);
	let confirmDelete = $state(false);

	async function copyMarkdown() {
		if (!inc) return;
		if (inc.pmDirty && !(await inc.savePostmortem())) return;
		if (await copyText(inc.postmortem?.markdown ?? "")) shell.toast("The postmortem is copied as Markdown.");
		else shell.toast("The clipboard is not available here.", "error");
	}
	function toggleComponent(id: string, on: boolean) {
		if (!incident) return;
		void inc?.patch({ componentIds: on ? [...incident.componentIds.filter((x) => x !== id), id] : incident.componentIds.filter((x) => x !== id) });
	}
	async function remove() {
		confirmDelete = false;
		if (await inc?.remove()) void goto(`${base}/monitors?section=incidents`);
	}
</script>

<svelte:head><title>{incident?.title ?? "Incident"} · Monitors · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="incident">
	<MonitorsRow {base} phone={viewport.phone} section="incidents" back>
		{#if incident && word}
			<h1 class="m-0 min-w-0 truncate text-body font-semibold">{incident.title}</h1>
			<span class="flex-none max-sm:hidden" data-incident-status={incident.status}><Status label={word.label} tone={word.tone} /></span>
			<span class="ml-auto flex flex-none items-center gap-2">
				<IconButton label="More" onclick={(e) => (moreAnchor = moreAnchor ? null : (e.currentTarget as HTMLElement))}><Icon name="ellipsis" size={18} /></IconButton>
			</span>
		{/if}
	</MonitorsRow>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		{#if !inc || inc.loading}
			<div class="grid h-full place-items-center"><Spinner size={18} /></div>
		{:else if !incident || !word}
			<div class="p-6"><EmptyState title={inc.missing ? "This incident is gone" : "The incident could not be read"} size="page">{inc.missing ? "It was deleted, or it is not in this workspace." : "Try again in a moment."}</EmptyState></div>
		{:else}
			<div class="mx-auto grid w-full max-w-[1240px] grid-cols-[minmax(0,1fr)_380px] gap-6 p-6 max-lg:grid-cols-1 max-sm:p-4">
				<div class="flex min-w-0 flex-col gap-6">
					{#if proposed || !incident.published}
						<div class="flex flex-col gap-3">
							{#if proposed}
								<div data-resolve-proposed>
									<Banner tone="amber">
										Every monitor behind this incident recovered {relativeTime(incident.resolveProposedAt)}. Resolve it?
										{#snippet action()}
											{#if canEdit}
												<Button variant="secondary" size="sm" loading={inc?.posting} onclick={() => inc?.acceptResolve()}>Resolve</Button>
												<Button variant="ghost" size="sm" onclick={() => inc?.dismissResolve()}>Keep open</Button>
											{/if}
										{/snippet}
									</Banner>
								</div>
							{/if}
							{#if !incident.published}
								<div data-incident-draft>
									<Banner tone="info">
										A draft: it is not on the public page and nobody was emailed.
										{#snippet action()}
											{#if canEdit}<Button variant="secondary" size="sm" onclick={() => inc?.patch({ published: true })}>Publish incident</Button>{/if}
										{/snippet}
									</Banner>
								</div>
							{/if}
						</div>
					{/if}

					<section class="flex flex-col gap-3 rounded-panel border border-line p-5 max-sm:p-4" data-incident-updates>
						<h2 class="m-0 text-h3 font-semibold">Updates</h2>
						{#if canEdit}
							<div class="flex flex-col gap-3" data-incident-update-form>
								<TextArea label="New update" value={inc.updateBody} rows={3} placeholder="What do you know now, and what happens next?" oninput={(v) => (inc!.updateBody = v)} />
								<div class="flex flex-wrap items-end gap-3">
									<Select label="Status" value={inc.updateStatus} options={STATUS_OPTIONS} onchange={(v) => (inc!.updateStatus = v as IncidentStatus)} />
									<span class="ml-auto flex flex-wrap items-center gap-3">
										<span class="text-small text-fg-muted">{incident.published ? "Subscribers are emailed." : "Not emailed while a draft."}</span>
										<Button variant="primary" loading={inc.posting} disabled={!inc.updateBody.trim()} onclick={() => inc?.postUpdate()}>Post update</Button>
									</span>
								</div>
							</div>
						{/if}
						<IncidentTimeline updates={incident.updates} />
					</section>

					<section class="flex flex-col gap-4 rounded-panel border border-line p-5 max-sm:p-4" data-incident-postmortem>
						<div class="flex flex-wrap items-center justify-between gap-2">
							<span class="flex flex-wrap items-center gap-3">
								<h2 class="m-0 text-h3 font-semibold">Postmortem</h2>
								<Status label={inc.postmortem?.published ? "Published" : "Not published"} tone={inc.postmortem?.published ? "ok" : "neutral"} />
								{#if inc.pmDirty}<span class="text-small text-fg-muted">Unsaved changes</span>{/if}
							</span>
							<span class="flex flex-wrap gap-2">
								{#if canEdit}
									<Button variant="secondary" size="sm" loading={inc.savingPm} disabled={!inc.pmDirty} onclick={() => inc?.savePostmortem()}>Save</Button>
									{#if inc.postmortem?.published}
										<Button variant="secondary" size="sm" onclick={() => inc?.unpublishPostmortem()}>Unpublish</Button>
									{:else}
										<Button variant="secondary" size="sm" loading={inc.publishingPm} onclick={() => inc?.publishPostmortem()}>Publish</Button>
									{/if}
								{/if}
								<Button variant="secondary" size="sm" onclick={copyMarkdown}><Icon name="copy" size={16} />Copy as Markdown</Button>
							</span>
						</div>
						<PostmortemEditor value={inc.pm} disabled={!canEdit} onchange={(next) => inc?.editPostmortem(next)} />
					</section>

					<section class="flex flex-col gap-4 rounded-panel border border-line p-5 max-sm:p-4" data-incident-drafts>
						<div class="flex flex-wrap items-center justify-between gap-2">
							<h2 class="m-0 text-h3 font-semibold">Drafts by your agent</h2>
							{#if canEdit}
								<span class="flex flex-wrap gap-2">
									<Button variant="secondary" size="sm" loading={inc.requesting === "brief"} disabled={!!inc.requesting} onclick={() => inc?.requestDraft("brief")}>Draft brief</Button>
									<Button variant="secondary" size="sm" loading={inc.requesting === "postmortem"} disabled={!!inc.requesting} onclick={() => inc?.requestDraft("postmortem")}>Draft postmortem</Button>
								</span>
							{/if}
						</div>
						<p class="m-0 text-small text-fg-muted">Your own agent reads the runs, pings, alerts and updates around this incident, with secrets masked, and writes a draft. Every claim cites its evidence. Nothing reaches the postmortem until you apply it, and nothing is published until you publish it.</p>
						{#if inc.draftError}<p class="m-0 text-body text-danger-text" role="alert" data-draft-error>{inc.draftError}</p>{/if}
						{#if inc.drafts.length}
							{#if inc.drafts.length > 1}
								<div class="flex min-w-0 flex-wrap gap-1.5" role="tablist" aria-label="Drafts">
									{#each inc.drafts as d (d.id)}
										<button
											type="button"
											role="tab"
											aria-selected={inc.openDraft === d.id}
											class={["flex h-8 items-center gap-2 rounded-control border px-2.5 text-small transition-colors duration-150", inc.openDraft === d.id ? "border-line-strong bg-surface-active text-fg" : "border-line bg-surface text-fg-muted hover:bg-surface-hover hover:text-fg"]}
											onclick={() => inc?.showDraft(d.id)}
										>
											{d.kind === "brief" ? "Brief" : d.kind === "update" ? "Update" : "Postmortem"}, {shortDateTime(d.createdAt)}, {DRAFT_WORD[d.status].toLowerCase()}
										</button>
									{/each}
								</div>
							{/if}
							{#if openDraft}
								<DraftReview
									draft={openDraft}
									evidence={openDraft.evidence}
									selected={inc.selected[openDraft.id] ?? []}
									{canEdit}
									busy={inc.draftBusy?.id === openDraft.id ? inc.draftBusy.action : null}
									onselect={(fields) => inc?.select(openDraft.id, fields)}
									onreview={() => inc?.review(openDraft.id)}
									onapply={() => inc?.apply(openDraft.id)}
								/>
							{/if}
						{:else}
							<p class="m-0 text-small text-fg-muted">None yet.</p>
						{/if}
					</section>
				</div>

				<aside class="flex min-w-0 flex-col gap-6">
					<section class="flex flex-col gap-3 rounded-panel border border-line p-5 max-sm:p-4" data-incident-details>
						<h2 class="m-0 text-h3 font-semibold">Details</h2>
						{#if canEdit}
							<TextField label="Title" value={inc.title} oninput={(v) => (inc!.title = v)} onblur={() => inc?.saveTitle()} onenter={() => inc?.saveTitle()} />
							<Select label="Status" value={incident.status} options={STATUS_OPTIONS} full onchange={(v) => inc?.patch({ status: v as typeof incident.status })} />
							<span class="-mt-2 text-small text-fg-muted">Changes the status without an update. To tell subscribers, post an update.</span>
							<Select label="Impact" value={incident.impact} options={IMPACT_OPTIONS} full onchange={(v) => inc?.patch({ impact: v as typeof incident.impact })} />
							<div class="flex items-start gap-3">
								<Toggle checked={incident.published} label="Published" onchange={(v) => inc?.patch({ published: v })} />
								<span class="flex flex-col gap-0.5 text-small"><span class="font-medium text-fg">Published</span><span class="text-fg-muted">{incident.published ? "On the public page." : "A draft only your team sees."}</span></span>
							</div>
						{/if}
						<dl class="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-small">
							{#if !canEdit}
								<dt class="text-fg-muted">Impact</dt><dd class="m-0 text-fg">{IMPACT[incident.impact].label}</dd>
								<dt class="text-fg-muted">Published</dt><dd class="m-0 text-fg">{incident.published ? "Yes" : "No, a draft"}</dd>
							{/if}
							<dt class="text-fg-muted">Status page</dt><dd class="m-0 min-w-0 truncate"><a href="{base}/monitors/status/{incident.pageId}" class="text-accent-text">{incident.pageTitle}</a></dd>
							<dt class="text-fg-muted">Started</dt><dd class="m-0 text-fg">{shortDateTime(incident.startedAt)}</dd>
							<dt class="text-fg-muted">Resolved</dt><dd class="m-0 text-fg">{incident.resolvedAt ? `${shortDateTime(incident.resolvedAt)}, lasted ${formatDuration(incident.startedAt, incident.resolvedAt).toLowerCase()}` : "None"}</dd>
							<dt class="text-fg-muted">Opened by</dt><dd class="m-0 text-fg">{incident.autoCreated ? "Failing monitors" : "A person"}</dd>
						</dl>
						{#if incident.internalNote}<p class="m-0 whitespace-pre-line break-words rounded-control bg-bg-subtle p-3 text-small text-fg">{incident.internalNote}</p>{/if}
					</section>
					<section class="flex flex-col gap-2 rounded-panel border border-line p-5 max-sm:p-4" data-incident-components>
						<h2 class="m-0 text-h3 font-semibold">Affected components</h2>
						{#if components.length}
							{#each components as c (c.id)}
								<span class="flex min-w-0 items-center gap-2 text-small text-fg">
									<Checkbox checked={incident.componentIds.includes(c.id)} label={c.name} disabled={!canEdit} onchange={(on) => toggleComponent(c.id, on)} />
									<span class="min-w-0 truncate">{c.name}</span>
								</span>
							{/each}
							<span class="text-small text-fg-muted">None chosen: the whole page.</span>
						{:else}
							<p class="m-0 text-small text-fg-muted">The page has no components; the incident is about the whole page.</p>
						{/if}
					</section>
				</aside>
			</div>
		{/if}
	</div>
</div>

{#if moreAnchor && incident}
	<Menu anchor={moreAnchor} placement="bottom-end" width={240} label="Incident" onclose={() => (moreAnchor = null)}>
		<MenuItem onselect={() => void goto(`${base}/monitors/status/${incident.pageId}`)}>Open status page</MenuItem>
		{#if canEdit}
			<MenuItem onselect={() => inc?.patch({ published: !incident.published })}>{incident.published ? "Make it a draft" : "Publish incident"}</MenuItem>
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => (confirmDelete = true)}>Delete incident…</MenuItem>
		{/if}
	</Menu>
{/if}
{#if confirmDelete && incident}
	<ConfirmDialog title={`Delete "${incident.title}"?`} body="Its updates, postmortem and drafts go with it, and it leaves the public page and its history." confirmLabel="Delete incident" tone="danger" onconfirm={remove} oncancel={() => (confirmDelete = false)} />
{/if}
