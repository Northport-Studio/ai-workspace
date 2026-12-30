<script lang="ts">
	import { onMount } from "svelte";
	import { Button, ConfirmDialog, EmptyState, Segmented, Select, SettingRow, SettingsHeading, Skeleton, Status, Tag } from "@yard/shared/ui";
	import { feedbackHeadline, feedbackRunnerLine } from "@yard/shared";
	import { admin, type FeedbackItem } from "#lib/admin/admin.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => {
		void admin.loadFeedback();
		void admin.loadFeedbackTargets();
	});
	const KIND = { feature: "Idea", bug: "Problem", other: "Feedback" } as Record<string, string>;
	const STATUS = { new: { label: "New", tone: "info" }, seen: { label: "Seen", tone: "neutral" }, in_progress: { label: "In progress", tone: "info" }, done: { label: "Done", tone: "ok" } } as const;
	const VIEWS = [
		{ value: "inbox", label: "Inbox" },
		{ value: "archived", label: "Archived" },
	];
	const madeLabel = (m: NonNullable<FeedbackItem["entry"]>["made"][number]) => (m.kind === "project" ? `Project: ${m.title}` : m.kind === "task" ? `Ticket${m.ref ? ` ${m.ref}` : ""}: ${m.title}` : `Prototype: ${m.title}`);
	const archivedView = $derived(admin.feedbackView === "archived");

	// Where in-app feedback also goes. The connected workspace is listed even when this admin cannot edit it.
	const connected = $derived(admin.feedbackWorkspace);
	const targets = $derived.by(() => {
		const options = (admin.feedbackTargets ?? []).map((w) => ({ value: w.id, label: w.name, hint: w.org }));
		return connected && !options.some((o) => o.value === connected.id) ? [{ value: connected.id, label: connected.name }, ...options] : options;
	});
	let picked = $state<string | null>(null);
	const target = $derived(targets.find((o) => o.value === (picked ?? connected?.id)) ?? null);
	let confirming = $state(false);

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
</script>

<SettingsHeading first title="Feedback" description="What people sent from the app. Mark it seen when you have read it, done when it is dealt with, and archive it to clear it from the inbox." />
<div class="mb-[12px]" data-admin-feedback-workspace={connected?.id ?? ""}>
	<SettingRow
		label="Also send to a workspace"
		description={connected
			? `New feedback also arrives in the workspace ${connected.name}, labelled Yard app, and an entry marked there is marked here.`
			: targets.length === 0 && admin.feedbackTargets
				? "New feedback can also arrive in a workspace's Feedback page. You need edit access to a workspace to choose one."
				: "New feedback can also arrive in a workspace's Feedback page, next to what its own form and API bring in. It is in this inbox only for now."}
	>
		{#if connected}<Button variant="ghost" size="sm" href="/{connected.orgSlug}/w/{connected.slug}/feedback">Open its feedback</Button>{/if}
		{#if targets.length > 0}
			<Select label="Workspace" hideLabel placeholder="Choose a workspace" value={target?.value ?? ""} options={targets} disabled={admin.busy !== null} onchange={(v) => (picked = v)} />
		{/if}
		{#if target && target.value !== connected?.id}
			<span data-admin-feedback-connect><Button variant="primary" size="sm" disabled={admin.busy !== null} onclick={() => (confirming = true)}>{connected ? "Move here" : "Connect"}</Button></span>
		{:else if connected}
			<Button variant="secondary" size="sm" loading={admin.busy === "feedback-connection"} disabled={admin.busy !== null} onclick={() => void disconnect()}>Disconnect</Button>
		{/if}
	</SettingRow>
</div>
<div class="mb-[12px]"><Segmented label="Feedback lists" items={VIEWS} value={admin.feedbackView} onchange={(v) => admin.showFeedback(v as "inbox" | "archived")} /></div>
{#if !admin.feedback}
	<Skeleton width={240} />
{:else if admin.feedback.length === 0}
	{#if archivedView}
		<EmptyState title="Nothing archived">Feedback you archive from the inbox shows up here.</EmptyState>
	{:else}
		<EmptyState title="No feedback yet">What people send from the app shows up here.</EmptyState>
	{/if}
{:else}
	<div class="flex flex-col gap-[8px]" data-admin-feedback={admin.feedbackView}>
		{#each admin.feedback as f (f.id)}
			<article class="flex flex-col gap-[6px] rounded-(--r-3) border border-line bg-(--panel) px-[14px] py-[12px]" data-feedback={f.status} data-feedback-archived={f.archivedAt ? "" : undefined}>
				<div class="flex flex-wrap items-center gap-[8px]">
					<Status label={STATUS[f.status].label} tone={STATUS[f.status].tone} />
					{#if f.context?.area === "environment"}<Tag>Environment</Tag>{/if}
					{#if f.context?.by === "agent"}<span class="contents" data-feedback-by-agent><Tag>Sent by an agent</Tag></span>{/if}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{KIND[f.kind] ?? f.kind}, {f.author ? `${f.author.name} <${f.author.email}>` : "someone who left"}, {relativeTime(f.createdAt)}{f.context?.path ? `, from ${f.context.path}` : ""}{f.archivedAt ? `, archived ${relativeTime(f.archivedAt)}` : ""}</span>
				</div>
				<span class="text-(length:--text-md)/(--lh) font-medium text-fg">{feedbackHeadline(f)}</span>
				{#if f.body}<p class="m-0 whitespace-pre-wrap text-(length:--text-md)/(--lh) text-fg">{f.body}</p>{/if}
				{#if f.context?.appVersion || f.context?.viewport}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{f.context?.appVersion ? `App ${f.context.appVersion}` : ""}{f.context?.viewport ? `, ${f.context.viewport.w}×${f.context.viewport.h}` : ""}</span>
				{/if}
				{#if f.context?.runner}
					<span class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" data-feedback-runner>{feedbackRunnerLine(f.context.runner)}</span>
				{/if}
				{#if connected && f.entry?.made.length}
					<!-- What was made from its copy in the workspace: said here, acted on there. -->
					<ul class="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-(length:--text-sm)/(--lh)" aria-label="Made from this feedback in {connected.name}" data-feedback-made={f.entry.made.length}>
						{#each f.entry.made as m (m.kind + m.id)}
							<li class="min-w-0 [overflow-wrap:anywhere]" data-feedback-made-kind={m.kind}>
								{#if m.removed}
									<span class="text-(--text-2)">{madeLabel(m)} (removed)</span>
								{:else}
									<a class="text-accent-text no-underline hover:underline" href={m.kind === "project" && m.slug ? `/${connected.orgSlug}/w/${connected.slug}/c/${m.slug}` : m.kind === "task" ? `/${connected.orgSlug}/w/${connected.slug}/tickets` : `/${connected.orgSlug}/w/${connected.slug}${m.sheetId ? `?sheet=${encodeURIComponent(m.sheetId)}` : ""}`}>{madeLabel(m)}</a>
								{/if}
								<span class="text-(--text-2)">{m.by ? `by ${m.by.name}, ` : ""}{relativeTime(m.at)}</span>
							</li>
						{/each}
					</ul>
				{/if}
				<div class="flex flex-wrap gap-[6px]">
					{#each ["new", "seen", "done"] as const as status (status)}
						{#if status !== f.status}<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={() => void admin.setFeedbackStatus(f.id, status)}>Mark {status}</Button>{/if}
					{/each}
					{#if connected && f.entry}<span data-feedback-open-in-workspace><Button variant="ghost" size="sm" href="/{connected.orgSlug}/w/{connected.slug}/feedback?entry={f.entry.id}">Open in workspace</Button></span>{/if}
					<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={() => void admin.setFeedbackArchived(f.id, !f.archivedAt)}>{f.archivedAt ? "Unarchive" : "Archive"}</Button>
				</div>
			</article>
		{/each}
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
