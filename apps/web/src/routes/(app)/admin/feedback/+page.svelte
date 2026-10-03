<script lang="ts">
	import { onMount } from "svelte";
	import { Button, EmptyState, Pill, SettingsHeading, Skeleton } from "@yard/shared/ui";
	import { admin } from "#lib/admin/admin.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadFeedback());
	const KIND = { feature: "Idea", bug: "Problem", other: "Other" } as Record<string, string>;
	const TONE = { new: "accent", seen: "muted", done: "green" } as const;
</script>

<SettingsHeading first title="Feedback" description="What people sent from the app. Mark it seen when you have read it, done when it is dealt with." />
{#if !admin.feedback}
	<Skeleton width={240} />
{:else if admin.feedback.length === 0}
	<EmptyState title="No feedback yet">What people send from the app shows up here.</EmptyState>
{:else}
	<div class="flex flex-col gap-[8px]" data-admin-feedback>
		{#each admin.feedback as f (f.id)}
			<article class="flex flex-col gap-[6px] rounded-[10px] border border-line bg-surface-2 px-[14px] py-[12px]" data-feedback={f.status}>
				<div class="flex flex-wrap items-center gap-[8px]">
					<Pill tone={TONE[f.status]}>{f.status}</Pill>
					<span class="text-[11.5px] text-fg-5">{KIND[f.kind] ?? f.kind} · {f.author ? `${f.author.name} <${f.author.email}>` : "someone who left"} · {relativeTime(f.createdAt)}{f.context?.path ? ` · from ${f.context.path}` : ""}</span>
				</div>
				<span class="text-[14px] font-medium text-fg">{f.title}</span>
				{#if f.body}<p class="m-0 whitespace-pre-wrap text-[13px] leading-[1.55] text-fg-3">{f.body}</p>{/if}
				{#if f.context?.appVersion || f.context?.viewport}
					<span class="font-mono text-[11px] text-fg-5">{f.context?.appVersion ? `app ${f.context.appVersion}` : ""}{f.context?.viewport ? ` · ${f.context.viewport.w}×${f.context.viewport.h}` : ""}</span>
				{/if}
				<div class="flex flex-wrap gap-[6px]">
					{#each ["new", "seen", "done"] as const as status (status)}
						{#if status !== f.status}<Button variant="ghost" size="xs" disabled={admin.busy !== null} onclick={() => void admin.setFeedbackStatus(f.id, status)}>Mark {status}</Button>{/if}
					{/each}
				</div>
			</article>
		{/each}
	</div>
{/if}
