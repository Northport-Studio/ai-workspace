<script lang="ts">
	import { tick } from "svelte";
	import { AgentMark, agentMarkFor, agentName, Avatar, Banner, Button, Icon, Spinner } from "@yard/shared/ui";
	import { plainBody, type AskContext, type AskSession } from "./ask.svelte.ts";

	/**
	 * The right panel's Ask tab (plan F39, Pane's `.p-askpanel` parts): who answers, what it sees of the page, the
	 * conversation and the composer. Enter asks; Shift+Enter is a new line.
	 */
	interface Props {
		ask: AskSession;
		/** The page's object: quoted with the question. */
		context: AskContext | null;
		/** Bumped to put the keyboard in the composer. */
		focus: number;
		userId: string | null;
	}

	let { ask, context, focus, userId }: Props = $props();

	// ui-state: the composer, to focus it
	let field = $state<HTMLTextAreaElement | null>(null);
	// ui-state: the conversation's scroller, kept at the newest message
	let body = $state<HTMLElement | null>(null);

	$effect(() => {
		if (focus > 0) void tick().then(() => field?.focus());
	});
	$effect(() => {
		void ask.messages.length;
		void ask.waiting;
		void tick().then(() => body?.scrollTo({ top: body.scrollHeight }));
	});

	const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

	function keydown(event: KeyboardEvent) {
		if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			void ask.send(context);
		}
	}
</script>

<div class="ask" data-panel="ask">
	<div class="p-askpanel-head">
		<span class="p-askpanel-who"><AgentMark {...agentMarkFor(ask.agent)} size="sm" />{agentName(ask.agent)} <small>your agent</small></span>
		<button type="button" class="p-ib sm" aria-label="New chat" title="New chat" onclick={() => ask.newChat()}><Icon name="square-pen" size={14} class="p-i" /></button>
	</div>
	{#if context}
		<div class="p-askpanel-ctx" data-ask="context"><Icon name="info" size={12} class="p-i" />Sees <span class="p-chip" data-type="project">{context.title}</span></div>
	{/if}
	<div class="p-askpanel-body" bind:this={body} aria-live="polite">
		{#if ask.error}
			<Banner tone="red">{ask.error}</Banner>
		{/if}
		{#if ask.loading && !ask.messages.length}
			<div class="wait"><Spinner size={16} /></div>
		{:else if !ask.messages.length}
			<div class="empty p-c3">
				<p>Ask {agentName(ask.agent)} about {context ? context.title : "this page"}: what changed, what to do next, or to draft something.</p>
			</div>
		{/if}
		{#each ask.messages as message (message.id)}
			{@const mine = !message.byAgent && message.author.id === userId}
			<div class={["p-msg", { mine }]} data-message={message.byAgent ? "agent" : "person"}>
				{#if message.byAgent}<AgentMark {...agentMarkFor(message.agent?.provider ?? ask.agent)} size="sm" />{:else}<Avatar name={message.author.name} seed={message.author.id} size={20} />{/if}
				<div class="p-msg-body">
					<div class="p-msg-meta"><b>{message.byAgent ? (message.agent?.label ?? agentName(ask.agent)) : message.author.name}</b><span class="p-c3">{time(message.createdAt)}</span></div>
					<p>{plainBody(message.body)}</p>
				</div>
			</div>
		{/each}
		{#if ask.waiting}
			<div class="p-msg" data-message="waiting"><AgentMark {...agentMarkFor(ask.agent)} size="sm" /><div class="p-msg-body p-c3">Thinking…</div></div>
		{/if}
	</div>
	<div class="p-composer">
		<textarea bind:this={field} bind:value={ask.draft} rows="2" placeholder="Ask {agentName(ask.agent)}…" aria-label="Ask {agentName(ask.agent)}" onkeydown={keydown}></textarea>
		<div class="p-composer-bar">
			<Button variant="primary" size="sm" icon="send" disabled={!ask.draft.trim() || ask.sending} onclick={() => void ask.send(context)}>Ask</Button>
		</div>
	</div>
</div>

<style>
	.ask {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
	}
	.ask .p-composer {
		margin: 0 10px 10px;
		flex: none;
	}
	/* The composer draws the field's frame and focus ring (:focus-within); the textarea inside it draws none of its own.
	   The app's global focus outline is `!important` in `@layer base`, so this override has to live in that layer. */
	@layer base {
		.ask .p-composer textarea:focus-visible {
			box-shadow: none;
			outline: none !important;
		}
	}
	.wait {
		display: flex;
		justify-content: center;
		padding: var(--s4);
	}
	.empty p {
		margin: 0;
	}
</style>
