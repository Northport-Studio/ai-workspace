<script lang="ts">
	/* The cards of an action the agent changed or called, under its reply. */
	import { goto } from "$app/navigation";
	import { ActionCallCard, ActionChangeCard } from "@yard/shared/ui";
	import type { ActionChatCards } from "#lib/actions/chat-cards.svelte.ts";
	import type { ChatMessageDto } from "./chat.svelte.ts";
	import type { WorkspaceSession } from "./panel-env.ts";

	let { message, session, actionModel }: { message: ChatMessageDto; session: WorkspaceSession; actionModel: ActionChatCards } = $props();
	const actionsBase = $derived(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}/actions`);
</script>

{#if message.actionVersion}
	{@const change = message.actionVersion}
	<ActionChangeCard
		title={`${change.title} · branch ${change.branch}`}
		files={change.files}
		problems={change.problems}
		applied={actionModel.applied.get(change.versionId) ?? null}
		busy={actionModel.busy === change.versionId}
		error={actionModel.errors.get(change.versionId) ?? null}
		canApply={session.canEdit}
		onapply={() => void actionModel.apply(change.versionId)}
		ondiff={() => void goto(`${actionsBase}/${encodeURIComponent(change.actionId)}?tab=versions`)}
	/>
{/if}
{#if message.actionRun}
	{@const call = message.actionRun}
	{@const number = actionModel.runNumber(call.runId)}
	<ActionCallCard
		toolName={call.toolName}
		params={call.params}
		state={actionModel.stateOf(call.runId)}
		runHref={`${actionsBase}/${encodeURIComponent(call.actionId)}/runs/${encodeURIComponent(call.runId)}`}
		runLabel={number ? `Run ${number}` : "Run"}
		busy={actionModel.busy === call.runId}
		error={actionModel.errors.get(call.runId) ?? null}
		onapprove={() => void actionModel.approve(call.runId)}
	/>
{/if}
