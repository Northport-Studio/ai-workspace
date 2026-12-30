<script lang="ts">
	/*
	 * "Changes by agents" on a doc: every edit an agent made or someone accepted, newest first, with which agent, whose
	 * turn it was, when, its first line, the chat it came from, and Undo while it is in the doc. Proposals still waiting
	 * are in their chat, not here.
	 */
	import { Button, DialogBody, DialogHeader, Icon, Modal, Spinner } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { agentName } from "#lib/chat/agent-choice.svelte.ts";
	import type { DocEdit } from "#lib/chat/doc-edits.svelte.ts";

	interface Props {
		title: string;
		edits: DocEdit[];
		loading: boolean;
		busy: string | null;
		canEdit: boolean;
		onundo: (id: string) => void;
		onopenchat: (chatId: string) => void;
		onclose: () => void;
	}

	let { title, edits, loading, busy, canEdit, onundo, onopenchat, onclose }: Props = $props();

	const shown = $derived([...edits].filter((edit) => edit.state !== "proposed").sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.position - a.position));
	const firstLine = (text: string) => text.split("\n").find((line) => line.trim())?.trim() ?? "";
	const WORD = { applied: "Applied", accepted: "Accepted", undone: "Undone", proposed: "Proposed" } as const;
</script>

<Modal width={560} label={`Changes by agents to "${title}"`} {onclose}>
	<div class="contents" data-dialog="doc-agent-changes">
		<DialogHeader title="Changes by agents" gap={8} />
		<DialogBody>
			{#if loading && !shown.length}
				<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner size={12} />Loading…</div>
			{:else if !shown.length}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-agent-changes-empty>No agent has changed this doc yet.</p>
			{:else}
				<ul class="m-0 flex list-none flex-col p-0">
					{#each shown as edit (edit.id)}
						<li class="flex min-w-0 items-start gap-3 border-t border-line py-2 first:border-t-0" data-agent-change={edit.state}>
							<Icon name="pencil" size={14} class="mt-1 flex-none text-(--text-2)" />
							<div class="flex min-w-0 flex-1 flex-col gap-0.5">
								<span class="truncate text-(length:--text-sm)/(--lh) text-fg" class:line-through={edit.state === "undone"} data-agent-change-line>{firstLine(edit.after) || `Took out: ${firstLine(edit.before)}`}</span>
								<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">
									{edit.agent ? agentName(edit.agent) : "An agent"}{edit.userName ? ` for ${edit.userName}` : ""} · {relativeTime(edit.createdAt)} · {WORD[edit.state]}
									· <button type="button" class="border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline hover:text-fg" data-agent-change-chat onclick={() => onopenchat(edit.chatId)}>Open chat</button>
								</span>
							</div>
							{#if canEdit && (edit.state === "applied" || edit.state === "accepted")}
								<span class="flex-none" data-agent-change-undo><Button variant="ghost" size="sm" disabled={busy !== null} onclick={() => onundo(edit.id)}>Undo</Button></span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</DialogBody>
	</div>
</Modal>
