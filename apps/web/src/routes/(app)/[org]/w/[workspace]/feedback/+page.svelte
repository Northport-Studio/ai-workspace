<script lang="ts">
	/*
	 * Feedback: what people sent this workspace through its hosted form and the API, and (when an instance admin
	 * sends it here, under Admin, Feedback) through Yard's own Feedback button, and the follow-ups a project's report
	 * left open when the project was closed, each naming that project. The inbox first; where feedback comes from below it.
	 */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { feedbackHeadline, feedbackRequestsText, feedbackRunnerLine } from "@yard/shared";
	import { Banner, Button, Checkbox, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Modal, Segmented, Select, Spinner, Status, Tag, TextArea, TextField, Toggle, type StatusTone } from "@yard/shared/ui";
	import { FeedbackInbox, type FeedbackEntry, type FeedbackSourceFilter, type FeedbackStateFilter } from "#lib/feedback/inbox.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { projectStatus } from "#lib/workspace/project-groups.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("feedback")));

	// svelte-ignore state_referenced_locally
	const inbox = new FeedbackInbox({ workspaceId: workspace.id, workspaceName: workspace.name, canEdit: () => session.canEdit, toast: (text, tone, action) => session.toast(text, tone, action) });
	$effect(() => {
		void workspace.id;
		untrack(() => void inbox.start());
	});

	const KIND = { feature: "Idea", bug: "Problem", other: "Other" } as const;
	const STATUS = { new: { label: "New", tone: "info" }, seen: { label: "Seen", tone: "neutral" }, in_progress: { label: "In progress", tone: "info" }, done: { label: "Done", tone: "ok" } } as const;
	const SOURCE = { form: "Form", api: "API", yard: "Yard app", project: "Follow-up" } as const;
	const EMAIL = [
		{ value: "optional", label: "Ask, but allow sending without" },
		{ value: "required", label: "Require it" },
		{ value: "off", label: "Do not ask" },
	];
	const views = $derived([
		{ value: "inbox", label: inbox.counts.inbox ? `Inbox ${inbox.counts.inbox}` : "Inbox" },
		{ value: "archived", label: inbox.counts.archived ? `Archived ${inbox.counts.archived}` : "Archived" },
	]);
	/** The summary of the list's states, each one a filter: "All 6", "New 3", "Seen 2", "In progress 0", "Done 1". */
	const states = $derived(
		(["all", "new", "seen", "in_progress", "done"] as const).map((value) => ({ value, label: `${value === "all" ? "All" : STATUS[value].label} ${inbox.stateCounts[value]}` })),
	);
	/** Where the entries come from, each one a filter: "Everything 6", "Feedback 4", "Follow-ups 2". */
	const sources = $derived(
		([["all", "Everything"], ["feedback", "Feedback"], ["follow-ups", "Follow-ups"]] as const).map(([value, label]) => ({ value, label: `${label} ${inbox.sourceCounts[value]}` })),
	);
	const shown = $derived(inbox.shown ?? []);
	/** What the list shows when the filters hide every entry: "No new follow-ups". */
	const hiddenTitle = $derived(`No ${inbox.state === "all" ? "" : `${STATUS[inbox.state].label.toLowerCase()} `}${inbox.source === "follow-ups" ? "follow-ups" : inbox.source === "feedback" ? "feedback" : "entries"}`);
	const form = $derived(inbox.form);
	const draft = $derived(inbox.draft);
	/** Who marked it seen, in progress or done, and when: a person, or the project made from it (started, then merged). */
	function statusBy(e: FeedbackEntry): string | null {
		const by = e.statusBy;
		if (!by || e.status === "new") return null;
		const when = e.statusAt ? `, ${relativeTime(e.statusAt)}` : "";
		if (by.project && e.status === "done") return `Done when ${by.project.title} was merged${when}`;
		if (by.project) return `${STATUS[e.status].label} since ${by.name} started ${by.project.title}${when}`;
		return `${STATUS[e.status].label} by ${by.name}${when}`;
	}
	/** A project made from an entry, as the sidebar says it ("Working", "Ready for PR", "Merged"…), while it is open in this workspace. */
	function projectState(m: FeedbackEntry["made"][number]): { label: string; tone: StatusTone } | null {
		if (m.kind !== "project" || m.removed) return null;
		const container = session.containerState?.byId(m.id);
		return container ? projectStatus(container) : null;
	}
	/** Done: it is dealt with, so nothing more is made from it (Prototype, Write spec and Start work are hidden). */
	const makes = (entries: FeedbackEntry[]) => entries.some((e) => e.status !== "done");
	const sender = (e: FeedbackEntry) => (e.name && e.email ? `${e.name} <${e.email}>` : (e.name ?? e.email ?? "no name given"));

	// ── Making something from an entry, or from the selected entries together ──
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	/** What the composer's text holds: a project's instructions, or a prototype's request. Several entries are shortened evenly to fit. */
	const MAX = { work: 20_000, prototype: 2000 } as const;
	/** The entries as requests take them: Yard's own feedback names its page by path, so this site's domain goes in front. */
	const requests = (entries: FeedbackEntry[]) => entries.map((e) => ({ ...e, host: e.source === "yard" ? page.url.host : null }));
	const picked = $derived(inbox.selected);
	/**
	 * "Prototype", "Write spec" and "Start work": the work composer, the same as everywhere else, with the entries as its
	 * text and as a chip. Nothing is made until it is sent there; what it makes is listed on the entries, and the inbox stays open.
	 */
	function make(entries: FeedbackEntry[], mode: "work" | "prototype", specFirst = false) {
		const label = entries.length === 1 ? feedbackHeadline(entries[0]!) : `${entries.length} entries`;
		session.work?.start({ mode, specFirst, text: feedbackRequestsText(requests(entries), MAX[mode]), feedback: { ids: entries.map((e) => e.id), label } });
	}
	// A project made from entries here is listed on them: the inbox loads again to show it.
	$effect(() => {
		if (session.work?.feedbackLinked) untrack(() => void inbox.load());
	});
	const madeLabel = (m: FeedbackEntry["made"][number]) => (m.kind === "project" ? `Project: ${m.title}` : "Prototype");

	// ── "Open in workspace" from the admin inbox: `?entry=<id>` lands on that entry, in the archive when it is there ──
	const wanted = $derived(page.url.searchParams.get("entry"));
	let landed = $state<string | null>(null);
	let searched = false;
	$effect(() => {
		const id = wanted;
		const entries = inbox.entries;
		if (!id || !entries || landed === id) return;
		if (entries.some((e) => e.id === id)) {
			landed = id;
			// The filters would hide it.
			if (!inbox.shown?.some((e) => e.id === id))
				untrack(() => {
					inbox.filterSource("all");
					inbox.filter("all");
				});
			requestAnimationFrame(() => document.querySelector(`[data-feedback-entry-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center" }));
		} else if (!searched) {
			// Not in this list: it may have been archived since.
			searched = true;
			untrack(() => inbox.show(inbox.view === "inbox" ? "archived" : "inbox"));
		}
	});

	let deleting = $state<FeedbackEntry | null>(null);
	let apiOpen = $state(false);
	const example = $derived(`curl -X POST ${inbox.apiUrl} \\
  -H "Authorization: Bearer $YARD_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"kind":"bug","title":"Export fails over 10 MB","body":"Steps to reproduce","email":"sam@example.com","page":"/exports"}'`);
	const formExample = $derived(form ? `curl -X POST ${form.submitUrl} \\
  -H "Content-Type: application/json" \\
  -d '{"kind":"feature","title":"Dark mode"}'` : "");
	const ROW = "flex flex-wrap items-center gap-x-4 gap-y-2 px-[14px] py-[12px]";
</script>

<svelte:head><title>Feedback · {workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="feedback" data-feedback-loaded={inbox.entries !== null} data-feedback-count={inbox.entries?.length ?? 0}>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[1000px] flex-col gap-5 px-8 pb-16 pt-6 max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			<header class="flex flex-col gap-1">
				<h1 class="m-0 text-h1 font-bold">Feedback</h1>
				<p class="m-0 text-body text-fg-muted">What people sent this workspace, from its form and the API, and the follow-ups closed projects left open. Mark an entry seen when you have read it, done when it is dealt with, and archive it to clear the inbox. An entry you start work on follows its project: in progress while it runs, done and archived once it is merged.</p>
			</header>

			<section class="flex flex-col gap-3" aria-label="Entries">
				<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
					<Segmented label="Feedback lists" items={views} value={inbox.view} onchange={(v) => inbox.show(v as "inbox" | "archived")} />
					{#if inbox.entries?.length}
						<span data-feedback-sources-filter={inbox.source}><Segmented label="Filter by source" items={sources} value={inbox.source} onchange={(v) => inbox.filterSource(v as FeedbackSourceFilter)} /></span>
						<span data-feedback-states={inbox.state}><Segmented label="Filter by state" items={states} value={inbox.state} onchange={(v) => inbox.filter(v as FeedbackStateFilter)} /></span>
					{/if}
				</div>
				{#if inbox.error}
					<Banner tone="red">
						The feedback could not be read: {inbox.error}
						{#snippet action()}<Button variant="secondary" size="sm" onclick={() => void inbox.load()}>Try again</Button>{/snippet}
					</Banner>
				{:else if !inbox.entries}
					<div class="flex items-center gap-2 text-body text-fg-muted"><Spinner />Reading the feedback</div>
				{:else if inbox.entries.length === 0}
					{#if inbox.view === "archived"}
						<EmptyState title="Nothing archived">Entries you archive from the inbox show up here.</EmptyState>
					{:else}
						<EmptyState title="No feedback yet">
							{form?.published ? "Share the form's link, or send entries through the API. They show up here." : "Publish the form below and share its link, or send entries through the API. They show up here."}
						</EmptyState>
					{/if}
				{:else if shown.length === 0}
					<EmptyState title={hiddenTitle}>
						{#if inbox.state === "all"}None of the {inbox.view === "archived" ? "archived entries" : "entries in the inbox"} is {inbox.source === "follow-ups" ? "a follow-up of a closed project" : "feedback people sent"}.{:else}None of the {inbox.view === "archived" ? "archived entries" : "entries in the inbox"} {inbox.source === "all" ? "" : inbox.source === "follow-ups" ? "that are follow-ups " : "that people sent "}is marked {STATUS[inbox.state].label.toLowerCase()}.{/if}
						{#snippet action()}<Button variant="secondary" size="sm" onclick={() => { inbox.filterSource("all"); inbox.filter("all"); }}>Show all</Button>{/snippet}
					</EmptyState>
				{:else}
					{#if inbox.canEdit}
						<div class="flex items-center gap-[8px] pl-[8px] text-small text-fg-muted" data-feedback-select-all>
							<Checkbox checked={inbox.allSelected} label={inbox.allSelected ? "Select none" : "Select all"} onchange={(on) => inbox.selectAll(on)} />
							<span>{inbox.selected.length ? `${inbox.selected.length} of ${shown.length} selected` : "Select all"}</span>
						</div>
					{/if}
					<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-panel border border-line bg-surface p-0" data-feedback-entries={inbox.view}>
						{#each shown as e (e.id)}
							<li class={["flex gap-[8px] py-[12px] pr-[14px]", inbox.canEdit ? "pl-[8px]" : "pl-[14px]", landed === e.id && "bg-accent-subtle"]} data-feedback-entry={e.status} data-feedback-source={e.source} data-feedback-entry-id={e.id} data-feedback-landed={landed === e.id || undefined} data-feedback-selected={inbox.selection.has(e.id) || undefined}>
								{#if inbox.canEdit}<Checkbox checked={inbox.selection.has(e.id)} label={`Select "${feedbackHeadline(e)}"`} onchange={(on) => inbox.toggle(e.id, on)} />{/if}
								<div class="flex min-w-0 flex-1 flex-col gap-[6px]">
									<div class="flex flex-wrap items-center gap-[8px]">
										<Status label={STATUS[e.status].label} tone={STATUS[e.status].tone} />
										{#if statusBy(e)}<span class="text-small text-fg-muted" data-feedback-status-by={e.statusBy?.project ? "project" : "person"}>{statusBy(e)}</span>{/if}
										<Tag>{SOURCE[e.source]}</Tag>
										{#if e.context?.area === "environment"}<Tag>Environment</Tag>{/if}
										{#if e.context?.by === "agent"}<Tag>Sent by an agent</Tag>{/if}
										<span class="min-w-0 text-small text-fg-muted [overflow-wrap:anywhere]">{KIND[e.kind]}, {sender(e)}, {relativeTime(e.createdAt)}{e.page ? `, from ${e.page}` : ""}{e.archivedAt ? `, archived ${relativeTime(e.archivedAt)}` : ""}</span>
									</div>
									<span class="text-body font-medium text-fg [overflow-wrap:anywhere]">{feedbackHeadline(e)}</span>
									{#if e.from}
										<span class="min-w-0 text-small text-fg-muted [overflow-wrap:anywhere]" data-feedback-from={e.from.removed ? "removed" : "project"}>
											{#if !e.from.removed && e.from.slug}From <a class="text-accent-text no-underline hover:underline" href={session.containerHref(e.from.slug)}>{e.from.title}</a>{:else}From {e.from.title} (removed){/if}
										</span>
									{/if}
									{#if e.body}<p class="m-0 whitespace-pre-wrap text-body text-fg [overflow-wrap:anywhere]">{e.body}</p>{/if}
									{#if e.context?.appVersion || e.context?.viewport}
										<span class="text-small text-fg-muted">{[e.context?.appVersion ? `App ${e.context.appVersion}` : "", e.context?.viewport ? `${e.context.viewport.w}×${e.context.viewport.h}` : ""].filter(Boolean).join(", ")}</span>
									{/if}
									{#if e.context?.runner}<span class="font-mono text-small text-fg-muted">{feedbackRunnerLine(e.context.runner)}</span>{/if}
									{#if e.made.length > 0}
										<ul class="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-small" aria-label="Made from this entry" data-feedback-made={e.made.length}>
											{#each e.made as m (m.kind + m.id)}
												<li class="min-w-0 [overflow-wrap:anywhere]" data-feedback-made-kind={m.kind} data-feedback-made-removed={m.removed || undefined}>
													{#if m.removed}
														<span class="text-fg-muted">{madeLabel(m)} (removed)</span>
													{:else if m.kind === "project" && m.slug}
														{@const state = projectState(m)}
														<a class="text-accent-text no-underline hover:underline" href={session.containerHref(m.slug)}>{madeLabel(m)}</a>
														{#if state}<span class="mx-[4px] inline-flex align-middle" data-feedback-made-state={state.label}><Status label={state.label} tone={state.tone} variant="plain" /></span>{/if}
													{:else}
														<a class="text-accent-text no-underline hover:underline" href={`${base}/prototypes/${m.id}`} title={m.title}>{madeLabel(m)}</a>
													{/if}
													<span class="text-fg-muted">{m.by ? `by ${m.by.name}, ` : ""}{relativeTime(m.at)}</span>
												</li>
											{/each}
										</ul>
									{/if}
									{#if inbox.canEdit}
										<div class="flex flex-wrap gap-[6px]" data-feedback-actions>
											{#if makes([e])}
												<Button variant="secondary" size="sm" onclick={() => make([e], "prototype")}>Prototype</Button>
												<Button variant="secondary" size="sm" onclick={() => make([e], "work", true)}>Write spec</Button>
												<Button variant="secondary" size="sm" onclick={() => make([e], "work")}>Start work</Button>
											{/if}
											{#each ["new", "seen", "done"] as const as status (status)}
												{#if status !== e.status}<Button variant="ghost" size="sm" disabled={inbox.busy !== null} onclick={() => void inbox.setStatus(e.id, status)}>Mark {status}</Button>{/if}
											{/each}
											<Button variant="ghost" size="sm" disabled={inbox.busy !== null} onclick={() => void inbox.setArchived(e.id, !e.archivedAt)}>{e.archivedAt ? "Unarchive" : "Archive"}</Button>
											<Button variant="ghost" size="sm" disabled={inbox.busy !== null} onclick={() => (deleting = e)}>Delete</Button>
										</div>
									{/if}
								</div>
							</li>
						{/each}
					</ul>
					{#if inbox.canEdit && picked.length > 0}
						<!-- One project or prototype from all the selected entries, or the same mark for all of them. It stays in view while the list scrolls under it. -->
						<div class="sticky bottom-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-panel border border-line-strong bg-surface px-3 py-2 shadow-overlay" role="group" aria-label="Selected entries" data-feedback-selection-bar={picked.length}>
							<span class="min-w-0 flex-1 basis-[160px] text-small text-fg" aria-live="polite">{picked.length === 1 ? "1 entry selected" : `${picked.length} entries selected`}</span>
							{#if makes(picked)}
								<div class="flex flex-wrap items-center gap-[6px]" data-feedback-selection-make>
									<Button variant="secondary" size="sm" onclick={() => make(picked, "prototype")}>Prototype</Button>
									<Button variant="secondary" size="sm" onclick={() => make(picked, "work", true)}>Write spec</Button>
									<Button variant="secondary" size="sm" onclick={() => make(picked, "work")}>Start work</Button>
								</div>
							{/if}
							<div class="flex flex-wrap items-center gap-[6px]" data-feedback-selection-mark>
								{#each ["new", "seen", "done"] as const as status (status)}
									<Button variant="ghost" size="sm" disabled={inbox.busy !== null || picked.every((e) => e.status === status)} onclick={() => void inbox.markSelected(status)}>Mark {status}</Button>
								{/each}
								<Button variant="ghost" size="sm" disabled={inbox.busy !== null} onclick={() => void inbox.archiveSelected(inbox.view === "inbox")}>{inbox.view === "inbox" ? "Archive" : "Unarchive"}</Button>
								<Button variant="ghost" size="sm" onclick={() => inbox.clearSelection()}>Clear</Button>
							</div>
						</div>
					{/if}
				{/if}
			</section>

			<section class="flex flex-col gap-2" aria-labelledby="feedback-sources" data-feedback-sources>
				<h2 id="feedback-sources" class="m-0 text-body font-bold">Where feedback comes from</h2>
				{#if !inbox.settingsLoaded}
					<div class="flex items-center gap-2 text-body text-fg-muted"><Spinner />Reading the setup</div>
				{:else}
					<div class="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
						<div class={ROW} data-feedback-source-row="form">
							<div class="flex min-w-0 flex-1 basis-[280px] flex-col gap-0.5">
								<span class="text-body font-medium text-fg">Hosted form</span>
								{#if form?.published}
									<a href={form.publicUrl} target="_blank" rel="noopener noreferrer" class="font-mono text-small text-accent-text no-underline hover:underline [overflow-wrap:anywhere]">{form.publicUrl}</a>
								{:else if form}
									<span class="text-small text-fg-muted">A draft: nobody can open it until you publish it.</span>
								{:else}
									<span class="text-small text-fg-muted">A page with a link of its own, where anyone can send an idea or a problem without an account.</span>
								{/if}
							</div>
							<Status label={form?.published ? "Published" : form ? "Draft" : "Not set up"} tone={form?.published ? "ok" : "neutral"} variant="plain" />
							{#if form?.published}<Button variant="secondary" size="sm" onclick={() => void inbox.copy(form.publicUrl, "the form's link")}>Copy link</Button>{/if}
							{#if inbox.canEdit}<span data-feedback-edit-form><Button variant={form ? "secondary" : "primary"} size="sm" onclick={() => inbox.editForm()}>{form ? "Edit form" : "Set up form"}</Button></span>{/if}
						</div>
						<div class={ROW} data-feedback-source-row="api">
							<div class="flex min-w-0 flex-1 basis-[280px] flex-col gap-0.5">
								<span class="text-body font-medium text-fg">API</span>
								<span class="text-small text-fg-muted">Send entries from your own product or support tool, with an API key.</span>
							</div>
							<Button variant="secondary" size="sm" onclick={() => (apiOpen = true)}>Show request</Button>
						</div>
					</div>
				{/if}
			</section>
		</div>
	</div>
</div>

{#if draft}
	<Modal width={520} label="Hosted form" sheet onclose={() => inbox.closeForm()} data-feedback-dialog="form">
		<DialogHeader title="Hosted form" description="Anyone with the link can send feedback. It asks what it is about, for a title and for details." />
		<DialogBody>
			<TextField label="Title" value={draft.title} autofocus oninput={(v) => (draft.title = v)} />
			<TextArea label="Description" rows={2} value={draft.description} placeholder="Shown under the title. Say what you want to hear about." oninput={(v) => (draft.description = v)} />
			<TextField label="Address" mono prefix="/feedback/" value={draft.slug} placeholder={form ? form.slug : "made from the workspace's name"} hint="Lowercase letters, digits and dashes." oninput={(v) => (draft.slug = v)} />
			<Select label="Email address" full value={draft.email} options={EMAIL} onchange={(v) => (draft.email = v as typeof draft.email)} />
			<label class="flex items-center gap-3 text-body text-fg">
				<Toggle label="Published" checked={draft.published} onchange={(on) => (draft.published = on)} />
				<span>Published <span class="text-fg-muted">{draft.published ? "(anyone with the link can send)" : "(a draft only you see)"}</span></span>
			</label>
			{#if inbox.draftError}<p class="m-0 text-small text-danger-text" role="alert">{inbox.draftError}</p>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => inbox.closeForm()}>Cancel</Button>
			<Button variant="primary" loading={inbox.busy === "form"} disabled={!draft.title.trim()} onclick={() => void inbox.saveForm()}>Save form</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if apiOpen}
	<Modal width={640} label="Send feedback through the API" sheet onclose={() => (apiOpen = false)} data-feedback-dialog="api">
		<DialogHeader title="Send feedback through the API" description="Entries sent this way show up in the inbox, labelled API." />
		<DialogBody>
			<div class="flex flex-col gap-2">
				<p class="m-0 text-body text-fg">With an API key that has the write scope. Give a title, details or both; kind is feature, bug or other.</p>
				<pre class="m-0 overflow-x-auto rounded-control border border-line bg-bg p-3 font-mono text-small text-fg">{example}</pre>
				<div class="flex flex-wrap gap-2">
					<Button variant="secondary" size="sm" onclick={() => void inbox.copy(example, "the request")}>Copy request</Button>
					<Button variant="ghost" size="sm" href="/{page.params.org}/settings/api-keys">Open API keys</Button>
					<Button variant="ghost" size="sm" href="/docs/api">Read the API reference</Button>
				</div>
			</div>
			{#if form?.published}
				<div class="flex flex-col gap-2">
					<p class="m-0 text-body text-fg">Without a key, to the published form's address. Send it from a server: a browser on another site is refused.</p>
					<pre class="m-0 overflow-x-auto rounded-control border border-line bg-bg p-3 font-mono text-small text-fg">{formExample}</pre>
					<div><Button variant="secondary" size="sm" onclick={() => void inbox.copy(formExample, "the request")}>Copy request</Button></div>
				</div>
			{/if}
		</DialogBody>
		<DialogFooter><Button variant="secondary" onclick={() => (apiOpen = false)}>Close</Button></DialogFooter>
	</Modal>
{/if}

{#if deleting}
	{@const entry = deleting}
	<ConfirmDialog title="Delete this entry?" body={`"${feedbackHeadline(entry)}" is removed for everyone in the workspace. This cannot be undone.`} confirmLabel="Delete entry" tone="danger" busy={inbox.busy === entry.id} onconfirm={() => void inbox.remove(entry.id).then(() => (deleting = null))} oncancel={() => (deleting = null)} />
{/if}
