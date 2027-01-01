<script lang="ts">
	/*
	 * Feedback: what people sent from the app, as a list with a search, open/handled chips and a kind filter. Each entry
	 * can be marked handled (done) or reopened, and archived. The workspace connection sits in a card above the list,
	 * and on a self-hosted server a second card sends feedback on to the Yard team (without who sent it).
	 */
	import { onMount } from "svelte";
	import { Alert, Button, ConfirmDialog, EmptyState, Segmented, Select, Skeleton, Status, Switch, Tag, TextField } from "@yard/shared/ui";
	import { feedbackHeadline, feedbackRunnerLine } from "@yard/shared";
	import { admin, type FeedbackItem } from "#lib/admin/admin.svelte.ts";
	import { counts, FEEDBACK_FILTERS, feedbackHandled, filterFeedback, showingText, type FeedbackFilter } from "#lib/admin/tables.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => {
		void admin.loadFeedback();
		void admin.loadFeedbackTargets();
	});
	const KIND = { feature: "Idea", bug: "Problem", other: "Feedback" } as Record<string, string>;
	const STATUS = { new: { label: "New", tone: "info" }, seen: { label: "Seen", tone: "neutral" }, in_progress: { label: "In progress", tone: "info" }, done: { label: "Handled", tone: "ok" } } as const;
	const VIEWS = [
		{ value: "inbox", label: "Inbox" },
		{ value: "archived", label: "Archived" },
	];
	const madeLabel = (m: NonNullable<FeedbackItem["entry"]>["made"][number]) => (m.kind === "project" ? `Project: ${m.title}` : m.kind === "task" ? `Item${m.ref ? ` ${m.ref}` : ""}: ${m.title}` : `Prototype: ${m.title}`);
	const archivedView = $derived(admin.feedbackView === "archived");

	// Where in-app feedback also goes. The connected workspace is listed even when this admin cannot edit it.
	const connected = $derived(admin.feedbackWorkspace);
	const targets = $derived.by(() => {
		const options = (admin.feedbackTargets ?? []).map((w) => ({ value: w.id, label: w.name, hint: w.org }));
		return connected && !options.some((o) => o.value === connected.id) ? [{ value: connected.id, label: connected.name }, ...options] : options;
	});
	let picked = $state<string | null>(null); // ui-state: the workspace picked before confirming
	const target = $derived(targets.find((o) => o.value === (picked ?? connected?.id)) ?? null);
	let confirming = $state(false); // ui-state: the connect confirm is open

	let query = $state(""); // ui-state: the search
	let status = $state<FeedbackFilter>("open"); // ui-state: the open/handled chip
	let kind = $state(""); // ui-state: the kind filter, "" for any

	const all = $derived(admin.feedback ?? []);
	const tally = $derived(counts(all, FEEDBACK_FILTERS.map((f) => f.value), (f) => (feedbackHandled(f) ? "handled" : "open")));
	const chips = $derived(FEEDBACK_FILTERS.map((f) => ({ value: f.value, label: `${f.label} ${tally[f.value]}` })));
	const kinds = $derived([{ value: "", label: "Any kind" }, ...[...new Set(all.map((f) => f.kind))].sort().map((k) => ({ value: k, label: KIND[k] ?? k }))]);
	const rows = $derived(filterFeedback(all, { query, status, kind }));

	async function connect() {
		if (!target) return;
		const imported = await admin.setFeedbackWorkspace(target.value);
		confirming = false;
		if (imported === null) return toasts.show(admin.error ?? "Could not change that", "error");
		picked = null;
		toasts.show(imported ? `Connected. ${imported} from this inbox ${imported === 1 ? "was" : "were"} brought along.` : "Connected");
	}

	async function disconnect() {
		if ((await admin.setFeedbackWorkspace(null)) === null) return toasts.show(admin.error ?? "Could not change that", "error");
		picked = null;
		toasts.show("Disconnected. What already arrived stays in the workspace.");
	}

	// Also to the Yard team: the address as typed before saving; null shows the saved one.
	const toYard = $derived(admin.feedbackToYard);
	let address = $state<string | null>(null); // ui-state: the submit address being edited
	const addressValue = $derived(address ?? (toYard && toYard.submitUrl !== toYard.defaultSubmitUrl ? toYard.submitUrl : ""));

	async function setToYard(on: boolean, submitUrl?: string) {
		if (!(await admin.setFeedbackToYard({ on, ...(submitUrl !== undefined ? { submitUrl } : {}) }))) return toasts.show(admin.error ?? "Could not change that", "error");
		address = null;
		toasts.show(submitUrl !== undefined ? "Address saved" : on ? "New feedback also goes to the Yard team" : "Feedback stays on this server");
	}

	async function mark(f: FeedbackItem, handled: boolean) {
		if (await admin.setFeedbackStatus(f.id, handled ? "done" : "seen")) toasts.show(handled ? "Marked handled" : "Reopened");
		else toasts.show(admin.error ?? "Could not change that", "error");
	}
</script>

<p class="p-c2 admin-lede">What people sent from the app. Mark an entry handled when it is dealt with, and archive it to clear it from the inbox.</p>

<section class="p-card fb-connect" data-admin-feedback-workspace={connected?.id ?? ""}>
	<div class="p-card-body fb-connect-body">
		<div class="fb-connect-text">
			<span class="fb-connect-title">Also send to a workspace</span>
			<span class="p-c2">
				{connected
					? `New feedback also arrives in the workspace ${connected.name}, labelled Yard app, and an entry marked there is marked here.`
					: targets.length === 0 && admin.feedbackTargets
						? "New feedback can also arrive in a workspace's Feedback page. You need edit access to a workspace to choose one."
						: "New feedback can also arrive in a workspace's Feedback page, next to what its own form and API bring in. It is in this inbox only for now."}
			</span>
		</div>
		<div class="fb-connect-actions">
			{#if connected}<Button variant="ghost" size="sm" href="/{connected.orgSlug}/w/{connected.slug}/feedback">Open its feedback</Button>{/if}
			{#if targets.length > 0}
				<Select label="Workspace" hideLabel size="sm" placeholder="Choose a workspace" value={target?.value ?? ""} options={targets} disabled={admin.busy !== null} onchange={(v) => (picked = v)} />
			{/if}
			{#if target && target.value !== connected?.id}
				<span data-admin-feedback-connect><Button variant="primary" size="sm" disabled={admin.busy !== null} onclick={() => (confirming = true)}>{connected ? "Move here" : "Connect"}</Button></span>
			{:else if connected}
				<Button variant="secondary" size="sm" loading={admin.busy === "feedback-connection"} disabled={admin.busy !== null} onclick={() => void disconnect()}>Disconnect</Button>
			{/if}
		</div>
	</div>
</section>

{#if toYard && !toYard.official}
	<section class="p-card fb-connect" data-admin-feedback-to-yard={toYard.on ? "on" : "off"}>
		<div class="p-card-body fb-connect-body">
			<div class="fb-connect-text">
				<span class="fb-connect-title">Also send feedback to the Yard team</span>
				<span class="p-c2">
					{toYard.on
						? "New feedback from the app also goes to the Yard team's feedback form: its kind, title, details, the page it came from and, for an environment gap, the runner's details. Never who sent it."
						: "Off: feedback from the app stays on this server. Turn it on to pass it to the people who build Yard as well. Who sent it is never included."}
				</span>
			</div>
			<div class="fb-connect-actions">
				<Switch checked={toYard.on} label="Also send feedback to the Yard team" disabled={admin.busy !== null} onchange={(on) => void setToYard(on)} />
			</div>
		</div>
		{#if toYard.delivery}
			<p class="p-card-body p-c2" role="status">{toYard.delivery.pending} forwarded entries waiting. {toYard.delivery.error ?? "Sending…"} Failed deliveries retry every minute while forwarding is on.</p>
		{/if}
		{#if toYard}
			<div class="p-card-body fb-connect-body fb-address">
				<div class="fb-address-field">
					<TextField size="sm" label="Submit address" placeholder={toYard.defaultSubmitUrl} hint="Leave empty for the official Yard feedback form." value={addressValue} oninput={(v) => (address = v)} />
				</div>
				{#if address !== null}
					<Button variant="secondary" size="sm" loading={admin.busy === "feedback-to-yard"} disabled={admin.busy !== null} onclick={() => void setToYard(toYard.on, address ?? "")}>Save address</Button>
				{/if}
			</div>
		{/if}
	</section>
{/if}

<div class="admin-filters">
	<Segmented size="sm" label="Feedback lists" items={VIEWS} value={admin.feedbackView} onchange={(v) => admin.showFeedback(v as "inbox" | "archived")} />
	<div class="admin-search"><TextField size="sm" label="Search" placeholder="Search by text or sender" value={query} oninput={(v) => (query = v)} /></div>
	<Select size="sm" label="Kind" hideLabel value={kind} options={kinds} onchange={(v) => (kind = v)} />
	<Segmented size="sm" label="Status" items={chips} value={status} onchange={(v) => (status = v as FeedbackFilter)} />
</div>
{#if admin.error && !admin.feedback}<Alert tone="danger" title="Feedback did not load">{admin.error}</Alert>{/if}

{#if !admin.feedback}
	<Skeleton width={240} />
{:else if all.length === 0}
	{#if archivedView}
		<EmptyState size="page" icon="inbox" title="Nothing archived">Feedback you archive from the inbox shows up here.</EmptyState>
	{:else}
		<EmptyState size="page" icon="message-square" title="No feedback yet">What people send from the app shows up here.</EmptyState>
	{/if}
{:else if rows.length === 0}
	<EmptyState size="page" icon="search" title="Nothing matches">Try another status, kind or search.</EmptyState>
{:else}
	<div class="p-card fb-list" data-admin-feedback={admin.feedbackView}>
		<ul class="fb-items" aria-label="Feedback">
			{#each rows as f (f.id)}
				{@const handled = feedbackHandled(f)}
				<li class={["fb-item", { "is-handled": handled }]} data-feedback={f.status} data-feedback-archived={f.archivedAt ? "" : undefined}>
					<div class="fb-meta">
						<Status label={STATUS[f.status].label} tone={STATUS[f.status].tone} />
						<Tag>{KIND[f.kind] ?? f.kind}</Tag>
						{#if f.context?.area === "environment"}<Tag>Environment</Tag>{/if}
						{#if f.context?.by === "agent"}<span class="fb-contents" data-feedback-by-agent><Tag>Sent by an agent</Tag></span>{/if}
						<span class="p-c2 fb-who">{f.author ? `${f.author.name} <${f.author.email}>` : "someone who left"}, {relativeTime(f.createdAt)}{f.context?.path ? `, from ${f.context.path}` : ""}{f.archivedAt ? `, archived ${relativeTime(f.archivedAt)}` : ""}</span>
					</div>
					<span class="fb-title">{feedbackHeadline(f)}</span>
					{#if f.body}<p class="fb-body">{f.body}</p>{/if}
					{#if f.context?.appVersion || f.context?.viewport}
						<span class="p-c2 fb-small">{f.context?.appVersion ? `App ${f.context.appVersion}` : ""}{f.context?.viewport ? `, ${f.context.viewport.w}×${f.context.viewport.h}` : ""}</span>
					{/if}
					{#if f.context?.runner}<span class="p-mono p-c2 fb-small" data-feedback-runner>{feedbackRunnerLine(f.context.runner)}</span>{/if}
					{#if connected && f.entry?.made.length}
						<!-- What was made from its copy in the workspace: said here, acted on there. -->
						<ul class="fb-made" aria-label="Made from this feedback in {connected.name}" data-feedback-made={f.entry.made.length}>
							{#each f.entry.made as m (m.kind + m.id)}
								<li data-feedback-made-kind={m.kind}>
									{#if m.removed}
										<span class="p-c2">{madeLabel(m)} (removed)</span>
									{:else}
										<a href={m.kind === "project" && m.slug ? `/${connected.orgSlug}/w/${connected.slug}/c/${m.slug}` : m.kind === "task" ? `/${connected.orgSlug}/w/${connected.slug}/items` : `/${connected.orgSlug}/w/${connected.slug}${m.sheetId ? `?sheet=${encodeURIComponent(m.sheetId)}` : ""}`}>{madeLabel(m)}</a>
									{/if}
									<span class="p-c2">{m.by ? `by ${m.by.name}, ` : ""}{relativeTime(m.at)}</span>
								</li>
							{/each}
						</ul>
					{/if}
					<div class="fb-actions">
						{#if handled}
							<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={() => void mark(f, false)}>Reopen</Button>
						{:else}
							<span data-feedback-mark-handled><Button variant="secondary" size="sm" disabled={admin.busy !== null} onclick={() => void mark(f, true)}>Mark handled</Button></span>
							{#if f.status === "new"}<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={() => void admin.setFeedbackStatus(f.id, "seen")}>Mark seen</Button>{/if}
						{/if}
						{#if connected && f.entry}<span data-feedback-open-in-workspace><Button variant="ghost" size="sm" href="/{connected.orgSlug}/w/{connected.slug}/feedback?entry={f.entry.id}">Open in workspace</Button></span>{/if}
						<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={() => void admin.setFeedbackArchived(f.id, !f.archivedAt)}>{f.archivedAt ? "Unarchive" : "Archive"}</Button>
					</div>
				</li>
			{/each}
		</ul>
		<div class="admin-table-foot"><span>{showingText(rows.length, all.length, ["entry", "entries"])}</span></div>
	</div>
{/if}

{#if confirming && target}
	<ConfirmDialog
		title="Send Yard's in-app feedback to {target.label}?"
		body={`Everything people on this instance send with the Feedback button, an agent's suggestion card or yard feedback will also arrive there, with the sender's name and email address. Everyone who can open ${target.label} can read it. What is in this inbox now is brought along, and marking or archiving an entry there does the same here.${connected ? ` It stops arriving in ${connected.name}.` : ""}`}
		confirmLabel={connected ? "Move here" : "Connect"}
		busy={admin.busy === "feedback-connection"}
		onconfirm={() => void connect()}
		oncancel={() => (confirming = false)}
	/>
{/if}

<style>
	.fb-connect {
		margin-bottom: var(--s3);
	}
	.fb-connect-body {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
	}
	.fb-connect-text {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		min-width: 0;
		flex: 1 1 320px;
		font-size: var(--text-sm);
	}
	.fb-address {
		align-items: flex-end;
		border-top: 1px solid var(--line);
	}
	.fb-address-field {
		flex: 1 1 320px;
		min-width: 0;
	}
	.fb-connect-title {
		font-weight: 500;
		color: var(--text);
	}
	.fb-connect-actions,
	.fb-meta,
	.fb-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
	}
	.fb-contents {
		display: contents;
	}
	.fb-items {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.fb-item {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s3) var(--s4);
		border-bottom: 1px solid var(--line);
	}
	.fb-item.is-handled .fb-title {
		color: var(--text-2);
	}
	.fb-who,
	.fb-small {
		font-size: var(--text-sm);
	}
	.fb-title {
		font-size: var(--text-md);
		font-weight: 500;
		color: var(--text);
	}
	.fb-body {
		margin: 0;
		white-space: pre-wrap;
		font-size: var(--text-md);
		color: var(--text);
	}
	.fb-made {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: var(--s1) var(--s4);
		font-size: var(--text-sm);
	}
	.fb-made li {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.fb-made a {
		color: var(--accent-text);
		text-decoration: none;
	}
	.fb-made a:hover {
		text-decoration: underline;
	}
	@media (max-width: 767px) {
		.fb-actions :global(.p-btn) {
			min-height: 48px;
		}
	}
</style>
