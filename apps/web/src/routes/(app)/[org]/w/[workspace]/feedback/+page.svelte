<script lang="ts">
	/*
	 * Feedback: what people sent this workspace through its hosted form and the API, and (when an instance admin
	 * connected it) through Yard's own Feedback button. The inbox first; where feedback comes from below it.
	 */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { feedbackRunnerLine } from "@yard/shared";
	import { Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Modal, Segmented, Select, Spinner, Status, Tag, TextArea, TextField, Toggle } from "@yard/shared/ui";
	import { FeedbackInbox, type FeedbackEntry } from "#lib/feedback/inbox.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("feedback")));

	// svelte-ignore state_referenced_locally
	const inbox = new FeedbackInbox({ workspaceId: workspace.id, workspaceName: workspace.name, canEdit: () => session.canEdit, isInstanceAdmin: () => auth.user?.isAdmin ?? false, toast: (text, tone) => session.toast(text, tone) });
	$effect(() => {
		void workspace.id;
		untrack(() => void inbox.start());
	});

	const KIND = { feature: "Idea", bug: "Problem", other: "Other" } as const;
	const STATUS = { new: { label: "New", tone: "info" }, seen: { label: "Seen", tone: "neutral" }, done: { label: "Done", tone: "ok" } } as const;
	const SOURCE = { form: "Form", api: "API", yard: "Yard app" } as const;
	const EMAIL = [
		{ value: "optional", label: "Ask, but allow sending without" },
		{ value: "required", label: "Require it" },
		{ value: "off", label: "Do not ask" },
	];
	const views = $derived([
		{ value: "inbox", label: inbox.counts.inbox ? `Inbox ${inbox.counts.inbox}` : "Inbox" },
		{ value: "archived", label: inbox.counts.archived ? `Archived ${inbox.counts.archived}` : "Archived" },
	]);
	const form = $derived(inbox.form);
	const draft = $derived(inbox.draft);
	const sender = (e: FeedbackEntry) => (e.name && e.email ? `${e.name} <${e.email}>` : (e.name ?? e.email ?? "no name given"));

	let deleting = $state<FeedbackEntry | null>(null);
	let apiOpen = $state(false);
	let connecting = $state(false);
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
				<p class="m-0 text-body text-fg-muted">What people sent this workspace, from its form and the API. Mark an entry seen when you have read it, done when it is dealt with, and archive it to clear the inbox.</p>
			</header>

			<section class="flex flex-col gap-3" aria-label="Entries">
				<div><Segmented label="Feedback lists" items={views} value={inbox.view} onchange={(v) => inbox.show(v as "inbox" | "archived")} /></div>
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
				{:else}
					<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-panel border border-line bg-surface p-0" data-feedback-entries={inbox.view}>
						{#each inbox.entries as e (e.id)}
							<li class="flex flex-col gap-[6px] px-[14px] py-[12px]" data-feedback-entry={e.status} data-feedback-source={e.source}>
								<div class="flex flex-wrap items-center gap-[8px]">
									<Status label={STATUS[e.status].label} tone={STATUS[e.status].tone} />
									<Tag>{SOURCE[e.source]}</Tag>
									{#if e.context?.area === "environment"}<Tag>Environment</Tag>{/if}
									{#if e.context?.by === "agent"}<Tag>Sent by an agent</Tag>{/if}
									<span class="min-w-0 text-small text-fg-muted [overflow-wrap:anywhere]">{KIND[e.kind]}, {sender(e)}, {relativeTime(e.createdAt)}{e.page ? `, from ${e.page}` : ""}{e.archivedAt ? `, archived ${relativeTime(e.archivedAt)}` : ""}</span>
								</div>
								<span class="text-body font-medium text-fg [overflow-wrap:anywhere]">{e.title}</span>
								{#if e.body}<p class="m-0 whitespace-pre-wrap text-body text-fg [overflow-wrap:anywhere]">{e.body}</p>{/if}
								{#if e.context?.appVersion || e.context?.viewport}
									<span class="text-small text-fg-muted">{[e.context?.appVersion ? `App ${e.context.appVersion}` : "", e.context?.viewport ? `${e.context.viewport.w}×${e.context.viewport.h}` : ""].filter(Boolean).join(", ")}</span>
								{/if}
								{#if e.context?.runner}<span class="font-mono text-small text-fg-muted">{feedbackRunnerLine(e.context.runner)}</span>{/if}
								{#if inbox.canEdit}
									<div class="flex flex-wrap gap-[6px]">
										{#each ["new", "seen", "done"] as const as status (status)}
											{#if status !== e.status}<Button variant="ghost" size="sm" disabled={inbox.busy !== null} onclick={() => void inbox.setStatus(e.id, status)}>Mark {status}</Button>{/if}
										{/each}
										<Button variant="ghost" size="sm" disabled={inbox.busy !== null} onclick={() => void inbox.setArchived(e.id, !e.archivedAt)}>{e.archivedAt ? "Unarchive" : "Archive"}</Button>
										<Button variant="ghost" size="sm" disabled={inbox.busy !== null} onclick={() => (deleting = e)}>Delete</Button>
									</div>
								{/if}
							</li>
						{/each}
					</ul>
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
						{#if inbox.isInstanceAdmin || inbox.yardConnected}
							<div class={ROW} data-feedback-source-row="yard" data-feedback-yard-connected={inbox.yardConnected}>
								<div class="flex min-w-0 flex-1 basis-[280px] flex-col gap-0.5">
									<span class="text-body font-medium text-fg">Yard's in-app feedback</span>
									<span class="text-small text-fg-muted">
										{#if inbox.yardConnected}
											What people send with the Feedback button, an agent's suggestion card or <code class="font-mono">yard feedback</code> on this instance arrives here.
										{:else if inbox.connection}
											It goes to the workspace {inbox.connection.name} now. Connecting it here moves it.
										{:else}
											What people on this instance send with the Feedback button and from the chat. It is in the admin inbox only for now.
										{/if}
									</span>
								</div>
								<Status label={inbox.yardConnected ? "Connected" : "Not connected"} tone={inbox.yardConnected ? "ok" : "neutral"} variant="plain" />
								{#if inbox.isInstanceAdmin && inbox.canEdit}
									{#if inbox.yardConnected}
										<Button variant="secondary" size="sm" loading={inbox.busy === "connection"} onclick={() => void inbox.connectYard(false)}>Disconnect</Button>
									{:else}
										<span data-feedback-connect><Button variant="secondary" size="sm" onclick={() => (connecting = true)}>Connect</Button></span>
									{/if}
								{/if}
							</div>
						{/if}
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
				<p class="m-0 text-body text-fg">With an API key that has the write scope. Only the title is required; kind is feature, bug or other.</p>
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

{#if connecting}
	<ConfirmDialog
		title="Connect Yard's in-app feedback to {workspace.name}?"
		body={`Everything people on this instance send with the Feedback button, an agent's suggestion card or yard feedback will also arrive here, with the sender's name and email address. Everyone who can open ${workspace.name} can read it. What is in the admin inbox now is brought along, and marking or archiving an entry here does the same there.${inbox.connection && !inbox.yardConnected ? ` It stops arriving in ${inbox.connection.name}.` : ""}`}
		confirmLabel="Connect"
		busy={inbox.busy === "connection"}
		onconfirm={() => void inbox.connectYard(true).then(() => (connecting = false))}
		oncancel={() => (connecting = false)}
	/>
{/if}

{#if deleting}
	{@const entry = deleting}
	<ConfirmDialog title="Delete this entry?" body={`"${entry.title}" is removed for everyone in the workspace. This cannot be undone.`} confirmLabel="Delete entry" tone="danger" busy={inbox.busy === entry.id} onconfirm={() => void inbox.remove(entry.id).then(() => (deleting = null))} oncancel={() => (deleting = null)} />
{/if}
