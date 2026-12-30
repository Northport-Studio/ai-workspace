<script lang="ts">
	/*
	 * A project's Chat view: the one conversation everyone on the project writes in (spec, Phase 5 item 20). `@claude`
	 * asks the writer's own agent, which answers here and runs in that person's own session; only the owner's agent
	 * changes the project, anyone else's posts a suggested change the owner approves. Under it, the summaries people
	 * shared of their own agent sessions, which the other agents read as context, with Share a summary… for mine.
	 */
	import { goto } from "$app/navigation";
	import { AGENT_HANDLES, agentSignature, proposalAs, readLine } from "@yard/shared";
	import type { ConversationMessageDto } from "@yard/shared/contract";
	import { Avatar, Button, DialogBody, DialogFooter, DialogHeader, Modal, ProposalCard, Spinner, TextArea } from "@yard/shared/ui";
	import AgentReply from "#lib/chat/AgentReply.svelte";
	import MessageComposer from "#lib/messages/MessageComposer.svelte";
	import { MessageMentions } from "#lib/messages/message-mentions.svelte.ts";
	import { ConversationView, messagesFor } from "#lib/messages/messages.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { ProjectTalk } from "./project-conversation.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		containerId: string;
	}

	let { session, containerId }: Props = $props();

	const me = $derived(session.user.id);
	const workspaceId = $derived(session.workspace?.id ?? "");
	const talk = $derived(new ProjectTalk(containerId));
	$effect(() => talk.load());
	const conversation = $derived(talk.conversation);

	const view = $derived(conversation && workspaceId ? new ConversationView(messagesFor(workspaceId, me), conversation.id) : null);
	$effect(() => view?.start());

	const mentions = $derived(
		workspaceId && conversation
			? new MessageMentions({
					workspaceId,
					people: () => (conversation?.members ?? []).filter((m) => m.id !== me).map((m) => ({ userId: m.id, name: m.name })),
					docs: () => (session.sheets?.library.docs ?? []).filter((doc) => !doc.archived),
					projects: () => session.containers.filter((c) => !c.closedAt).map((c) => ({ id: c.id, name: c.title || c.slug })),
					repos: () => [],
				})
			: null,
	);

	function readMore(on: ConversationView, message: ConversationMessageDto) {
		const handle = AGENT_HANDLES.find((a) => a.provider === message.agent?.provider)?.handle;
		if (handle) void on.post(`@${handle} Read more: the 50 messages before #${message.seq}`, []);
	}

	/** My own agent session on this project: the chat whose summary I may share. */
	const myChat = $derived(session.chats.tabs(containerId).ordered.find((chat) => chat.owner?.id === me) ?? null);
</script>

<section class="mx-auto flex min-h-0 w-full max-w-[820px] flex-1 flex-col gap-4 px-5 py-4 max-sm:px-4" data-project-conversation>
	{#if talk.failed}
		<p class="text-(length:--text-md)/(--lh) text-danger-text">{talk.failed}</p>
	{:else if !view}
		<Spinner />
	{:else}
		<div class="flex flex-col gap-1" data-project-conversation-messages>
			{#if view.loaded && !view.messages.length}
				<p class="text-(length:--text-md)/(--lh) text-(--text-2)">Everyone on the project writes here. Type <span class="font-mono">@claude</span> to ask your own agent: it answers here and works in your own session.</p>
			{/if}
			{#each view.messages as message (message.id)}
				<article class="flex gap-3 py-2" data-message={message.id}>
					<Avatar name={message.author.name} seed={message.author.id} size={28} />
					<div class="min-w-0 flex-1">
						<div class="flex items-baseline gap-2 text-(length:--text-md)/(--lh)">
							<span class="font-medium">{message.agent ? agentSignature(message.agent.provider, message.author.name) : message.author.name}</span>
							<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{relativeTime(message.createdAt)}</span>
						</div>
						{#if message.deletedAt}
							<p class="text-(length:--text-md)/(--lh) italic text-(--text-2)">Message deleted</p>
						{:else}
							<div class="break-words text-(length:--text-md)/(--lh)"><AgentReply text={message.body} /></div>
							{#if message.agent?.read.length}
								<p class="mt-1 flex flex-wrap items-center gap-x-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-agent-read>
									<span>{readLine(message.agent.read)}</span>
									<button type="button" class="font-medium text-accent-text hover:underline" onclick={() => readMore(view, message)}>Read more</button>
								</p>
							{/if}
							{#if message.proposal}
								{@const card = message.proposal}
								<div class="mt-1.5 max-w-xl">
									<ProposalCard
										proposal={proposalAs(card, me)}
										busy={view.proposalBusy === card.id}
										error={view.proposalErrors[card.id] || undefined}
										onconfirm={() => void view.proposal(message, { kind: "confirm" })}
										onsave={(payload) => void view.proposal(message, { kind: "edit", payload })}
										oncancel={() => void view.proposal(message, { kind: "cancel" })}
										ondecide={(decision, choice) => void view.proposal(message, { kind: "decide", decision, choice })}
										onundo={() => void view.proposal(message, { kind: "undo" })}
										onopen={(href) => void goto(href)}
										onopenbeside={(href) => void goto(href)}
									/>
								</div>
							{/if}
						{/if}
					</div>
				</article>
			{/each}
		</div>
		{#if view.error}<p class="text-(length:--text-sm)/(--lh) text-danger-text">{view.error}</p>{/if}
		<MessageComposer value={view.draft} placeholder="Message the project · @claude asks your agent" {mentions} oninput={(value) => (view.draft = value)} onsend={() => void view.send()} attachments={view.attachments} uploading={view.uploading} onfiles={(files) => void view.attach(files)} ondetach={(path) => view.detach(path)} />

		<div class="flex flex-col gap-2 border-t border-line pt-3" data-project-summaries>
			<div class="flex items-center gap-2">
				<h3 class="flex-1 text-(length:--text-md)/(--lh) font-medium">Shared summaries</h3>
				{#if myChat}<Button size="sm" variant="secondary" onclick={() => myChat && void talk.openShare(myChat.id)}>{talk.mine ? "Edit my summary…" : "Share a summary…"}</Button>{/if}
			</div>
			{#if !talk.summaries.length}
				<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">Nobody shared a summary of their agent session yet. A shared summary is what the other people's agents read of it; the session itself stays private.</p>
			{/if}
			{#each talk.summaries as summary (summary.chatId)}
				<div class="rounded-(--r-3) border border-line bg-(--panel) px-3 py-2" data-summary={summary.user.id}>
					<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
						<span class="flex-1"><span class="font-medium text-fg">{summary.user.name}</span> · {relativeTime(summary.sharedAt)}</span>
						{#if summary.mine}<Button size="xs" variant="ghost" onclick={() => void talk.unshare(summary)}>Stop sharing</Button>{/if}
					</div>
					<p class="mt-1 whitespace-pre-wrap text-(length:--text-md)/(--lh)">{summary.summary}</p>
				</div>
			{/each}
		</div>
	{/if}
</section>

{#if talk.sharing}
	{@const sharing = talk.sharing}
	<Modal width={520} label="Share a summary with the project" onclose={() => (talk.sharing = null)}>
		<DialogHeader title="Share a summary with the project" description="Other people's agents on this project read it as context. Your session itself stays private; edit what it says first." />
		<DialogBody>
			{#if sharing.busy && !sharing.text}
				<Spinner />
			{:else}
				<TextArea label="Summary" rows={8} value={sharing.text} oninput={(value) => (sharing.text = value)} />
			{/if}
			{#if sharing.error}<p class="mt-2 text-(length:--text-sm)/(--lh) text-danger-text">{sharing.error}</p>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" onclick={() => (talk.sharing = null)}>Cancel</Button>
			<Button variant="primary" disabled={sharing.busy || !sharing.text.trim()} onclick={() => myChat && void talk.share(myChat.id)}>Share</Button>
		</DialogFooter>
	</Modal>
{/if}
