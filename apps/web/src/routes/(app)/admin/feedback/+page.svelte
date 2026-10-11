<script lang="ts">
	import { onMount } from "svelte";
	import { Button, EmptyState, Segmented, SettingsHeading, Skeleton, Status, Tag } from "@yard/shared/ui";
	import { feedbackRunnerLine } from "@yard/shared";
	import { admin } from "#lib/admin/admin.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadFeedback());
	const KIND = { feature: "Idea", bug: "Problem", other: "Other" } as Record<string, string>;
	const STATUS = { new: { label: "New", tone: "info" }, seen: { label: "Seen", tone: "neutral" }, done: { label: "Done", tone: "ok" } } as const;
	const VIEWS = [
		{ value: "inbox", label: "Inbox" },
		{ value: "archived", label: "Archived" },
	];
	const archivedView = $derived(admin.feedbackView === "archived");
</script>

<SettingsHeading first title="Feedback" description="What people sent from the app. Mark it seen when you have read it, done when it is dealt with, and archive it to clear it from the inbox." />
<p class="m-0 mb-[12px] text-body text-fg-muted" data-admin-feedback-workspace={admin.feedbackWorkspace?.id ?? ""}>
	{#if admin.feedbackWorkspace}
		{@const ws = admin.feedbackWorkspace}
		New feedback also arrives in the workspace {ws.name}, and an entry marked there is marked here. <a class="text-accent-text" href="/{ws.orgSlug}/w/{ws.slug}/feedback">Open its feedback</a>
	{:else}
		To work on these in a workspace, next to feedback from your own form and API, open that workspace's Feedback page and connect Yard's in-app feedback.
	{/if}
</p>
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
			<article class="flex flex-col gap-[6px] rounded-panel border border-line bg-surface px-[14px] py-[12px]" data-feedback={f.status} data-feedback-archived={f.archivedAt ? "" : undefined}>
				<div class="flex flex-wrap items-center gap-[8px]">
					<Status label={STATUS[f.status].label} tone={STATUS[f.status].tone} />
					{#if f.context?.area === "environment"}<Tag>Environment</Tag>{/if}
					{#if f.context?.by === "agent"}<span class="contents" data-feedback-by-agent><Tag>Sent by an agent</Tag></span>{/if}
					<span class="text-small text-fg-muted">{KIND[f.kind] ?? f.kind}, {f.author ? `${f.author.name} <${f.author.email}>` : "someone who left"}, {relativeTime(f.createdAt)}{f.context?.path ? `, from ${f.context.path}` : ""}{f.archivedAt ? `, archived ${relativeTime(f.archivedAt)}` : ""}</span>
				</div>
				<span class="text-body font-medium text-fg">{f.title}</span>
				{#if f.body}<p class="m-0 whitespace-pre-wrap text-body text-fg">{f.body}</p>{/if}
				{#if f.context?.appVersion || f.context?.viewport}
					<span class="text-small text-fg-muted">{f.context?.appVersion ? `App ${f.context.appVersion}` : ""}{f.context?.viewport ? `, ${f.context.viewport.w}×${f.context.viewport.h}` : ""}</span>
				{/if}
				{#if f.context?.runner}
					<span class="font-mono text-small text-fg-muted" data-feedback-runner>{feedbackRunnerLine(f.context.runner)}</span>
				{/if}
				<div class="flex flex-wrap gap-[6px]">
					{#each ["new", "seen", "done"] as const as status (status)}
						{#if status !== f.status}<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={() => void admin.setFeedbackStatus(f.id, status)}>Mark {status}</Button>{/if}
					{/each}
					<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={() => void admin.setFeedbackArchived(f.id, !f.archivedAt)}>{f.archivedAt ? "Unarchive" : "Archive"}</Button>
				</div>
			</article>
		{/each}
	</div>
{/if}
