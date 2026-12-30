<script lang="ts">
	/* What is said over the reply box: a fork to confirm, why the last send was refused, the terminal, why nothing can be sent. */
	import { Banner, ChatForkConfirm, ChatTerminalBanner, Icon, IconButton } from "@yard/shared/ui";
	import type { ChatController } from "./chat.svelte.ts";

	interface Props {
		chat: ChatController | null;
		/** Where an org admin approves the computer's vault access. */
		vaultHref: string | null;
		blocked: string | null;
		canAct: boolean;
		/** The tab shown is not on the open doc: where it is, and the way back to the doc's chats. */
		detached: { title: string | null } | null;
		docTitle: string;
		onshowdocchats?: () => void;
		onshowterminal: () => Promise<void>;
		/** "Edit context" of a pinned chat, when it is offered. */
		oneditcontext?: () => void;
		/** Composer is turned off here (the whole app as mods): where to turn it on, after the blocked line. */
		turnOnComposerHref?: string;
	}

	let { chat, vaultHref, blocked, canAct, detached, docTitle, onshowdocchats, onshowterminal, oneditcontext, turnOnComposerHref }: Props = $props();
</script>

<div class="flex min-h-0 shrink flex-col gap-[8px] overflow-y-auto empty:hidden">
	{#if chat?.forkAsk}
		{@const ask = chat.forkAsk}
		<ChatForkConfirm owner={ask.owner} answering={ask.kind === "answer"} busy={chat.forking} oncancel={() => chat.cancelFork()} onconfirm={() => void chat.confirmFork()} />
	{/if}
	{#if chat?.problem && chat.problem.code !== "agent_not_connected" && chat.problem.code !== "container_deleted"}
		<Banner tone="red">
			{chat.problem.message}
			{#if chat.problem.code === "vault_missing" && vaultHref}<a href={vaultHref} class="underline hover:text-fg" data-chat-vault-approve>Approve it on the Computers page</a>{/if}
			{#snippet action()}
				<IconButton label="Dismiss" size={24} onclick={() => chat.dismissProblem()}><Icon name="x" size={16} /></IconButton>
			{/snippet}
		</Banner>
	{/if}
	{#if chat?.inTerminal || chat?.terminalPending}
		<ChatTerminalBanner onshow={chat.terminalId ? () => void onshowterminal() : undefined} onend={chat.mine && canAct ? () => void chat.endTerminal() : undefined} ending={chat.endingTerminal} pending={!chat.inTerminal && chat.terminalPending} />
	{/if}
	{#if blocked}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" role="note" data-chat-blocked>{blocked}{#if turnOnComposerHref}{" "}<a class="font-medium text-accent-text" href={turnOnComposerHref} data-turn-on-composer>Turn on Composer</a>{/if}</p>
	{/if}
	<!-- The tab shown is not on the open doc: said where the reply is written, with the way back to the doc's chats. -->
	{#if detached && onshowdocchats}
		<div role="status" class="flex flex-none items-center gap-2 rounded-(--r-2) bg-warn-bg px-3 py-2 text-(length:--text-sm)/(--lh) text-warn-text" data-chat-elsewhere>
			<Icon name="file-text" size={14} class="flex-none" />
			<span class="min-w-0 flex-1"><strong>Not attached to {docTitle}.</strong> {detached.title ? `This chat is on ${detached.title}.` : "This chat is not on any doc."}</span>
			<button type="button" class="inline-flex h-7 flex-none items-center gap-1 rounded-(--r-2) border border-line bg-bg px-2 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover) max-sm:h-11" data-open-doc-chats onclick={onshowdocchats}><Icon name="message-square" size={12} />{docTitle}'s chats</button>
		</div>
	{/if}
	{#if oneditcontext}
		<button type="button" class="flex min-h-8 flex-none items-center gap-1.5 self-start rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover) max-sm:min-h-11" data-chat-edit-context onclick={oneditcontext}><Icon name="sliders-horizontal" size={16} class="text-(--text-2)" />Edit context</button>
	{/if}
</div>
