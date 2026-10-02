<script lang="ts">
	import { onMount, untrack } from "svelte";
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { Banner, Composer, ContextChips, ModelPicker, Popover } from "@horus/shared/ui";
	import { AgentChoiceState } from "#lib/chat/agent-choice.svelte.ts";
	import ChatFeed from "#lib/chat/ChatFeed.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** Width in px, or a CSS length when the sidebar lies over the canvas. */
		width: string;
	}

	let { session, width }: Props = $props();

	const workspace = $derived(session.workspace!);
	const scope = $derived(session.chatScope);
	/** The workspace chat, or the open container's. Each keeps its own messages and composer. */
	const chat = $derived(session.chat);
	const me = $derived(session.user.id);

	// Which agent messages go to. The sidebar is recreated with the session, so the workspace is fixed for its lifetime.
	const agent = untrack(() => new AgentChoiceState(session.workspace!.id, () => ({ provider: session.workspace?.defaultAgent ?? null, model: session.workspace?.defaultModel ?? null, effort: session.workspace?.defaultEffort ?? null })));
	let pickerAnchor = $state<HTMLElement | null>(null);

	onMount(() => void agent.load());

	$effect(() => {
		const current = chat;
		untrack(() => {
			if (!current.loaded && !current.loading) void current.load();
		});
	});

	// The canvas selection is the chat's context. A page change empties the selection (its canvas goes away);
	// that is not the person deselecting, so the chips of each chat stay until the selection changes again.
	let navigating = false;
	let keepOnEmpty = false;
	beforeNavigate(() => {
		navigating = true;
	});
	afterNavigate(() => {
		navigating = false;
		keepOnEmpty = true;
	});
	$effect(() => {
		const blocks = session.contextBlocks;
		const current = chat;
		untrack(() => {
			if (navigating || (blocks.length === 0 && keepOnEmpty)) return;
			keepOnEmpty = false;
			current.setContext(blocks.map((block) => ({ id: block.id, label: session.titleOf(block).slice(0, 22) || "Untitled" })));
		});
	});

	/** Why nothing can be sent, or null when it can. */
	const blocked = $derived(
		chat.deleted
			? "This container was deleted. Its chat is read-only."
			: workspace.role === "viewer"
				? "Viewers can read the chat but not send messages."
				: workspace.status !== "ready"
					? "The workspace is not ready yet."
					: !session.runnerOnline
						? "The runner is offline, so the agent cannot run. The chat is read-only."
						: null,
	);

	const intro = $derived(
		scope
			? `Container agent for "${scope.title}". I work only inside this container's worktrees.`
			: 'Workspace agent. Select blocks and use "Create spec" to start a container, or ask me about anything on the canvas.',
	);

	const queued = $derived(
		chat.queue.map((item) => ({
			id: item.id,
			text: item.author.id === me ? item.text : `${item.author.name}: ${item.text}`,
			// People take back their own; owners can clear anyone's.
			removable: item.author.id === me || session.isOwner,
		})),
	);

	function removeChip(id: string) {
		chat.removeContext(id);
		session.deselect(id);
	}

	function answer() {
		const asking = chat.openQuestions;
		if (asking) void chat.answer(asking.questions, chat.answers, agent.choice);
	}
</script>

<aside aria-label="Chat" class="flex min-h-0 flex-none flex-col bg-surface" style="width:{width}" data-sidebar="right" data-chat-status={chat.status} data-chat-id={chat.id}>
	<div class="flex flex-none items-center gap-[8px] border-b border-line-faint px-[12px] py-[10px]" data-chat-header>
		<span class="text-[12.5px] font-semibold">Chat</span>
		<span class="min-w-0 truncate rounded-[5px] bg-hover px-[7px] py-[2px] font-mono text-[10.5px] text-fg-3" data-chat-scope>{scope ? `container · ${scope.title}` : `workspace agent · ${workspace.name}`}</span>
	</div>

	{#key chat}
		<ChatFeed {chat} {me} {intro} onanswer={answer} />
	{/key}

	<div class="flex flex-none flex-col gap-[8px] border-t border-line-faint p-[12px]">
		{#if chat.problem && chat.problem.code !== "agent_not_connected" && chat.problem.code !== "container_deleted"}
			<Banner tone="red">
				{chat.problem.message}
				{#snippet action()}
					<button type="button" aria-label="Dismiss" class="border-none bg-transparent px-[6px] py-[2px] text-[13px] text-inherit hover:text-fg" onclick={() => chat.dismissProblem()}>×</button>
				{/snippet}
			</Banner>
		{/if}
		{#if blocked}
			<p class="m-0 text-[11.5px] leading-[1.45] text-fg-4" role="note" data-chat-blocked>{blocked}</p>
		{/if}
		<ContextChips chips={chat.context} emptyText={scope ? "whole container · select blocks to focus" : "whole workspace · select blocks to focus"} onremove={removeChip} />
		<Composer
			value={chat.draft}
			placeholder={blocked ? "Chat is read-only" : scope ? "Ask about this container…" : "Ask about the workspace or the open container…"}
			working={chat.running && blocked === null}
			disabled={blocked !== null}
			modelLabel={agent.label}
			attachments={chat.attachments}
			{queued}
			oninput={(value) => (chat.draft = value)}
			onsend={() => chat.submit(agent.choice)}
			onstop={() => chat.stop()}
			onattach={(files) => chat.attach(files)}
			onremoveattachment={(id) => chat.removeAttachment(id)}
			onpickmodel={(anchor) => (pickerAnchor = pickerAnchor ? null : anchor)}
			onremovequeued={blocked ? undefined : (id) => chat.unqueue(id)}
		/>
	</div>
</aside>

{#if pickerAnchor}
	<Popover anchor={pickerAnchor} placement="top-start" width={280} padding={0} label="Agent and model" onclose={() => (pickerAnchor = null)}>
		<div data-chat-picker>
			<ModelPicker
				agents={agent.agents}
				agent={agent.provider ?? ""}
				model={agent.model}
				effort={agent.effort}
				efforts={agent.efforts}
				onselect={(provider, model) => {
					agent.select(provider, model);
					pickerAnchor = null;
				}}
				oneffort={(effort) => agent.setEffort(effort)}
				onconnect={() => {
					pickerAnchor = null;
					void goto("/account#agents");
				}}
			/>
		</div>
	</Popover>
{/if}
