<script lang="ts" module>
	/** A line of the Ask conversation, as the panel draws it. */
	export interface AskLine {
		id: string;
		/** The agent's answer, or the person's question. */
		agent: boolean;
		who: string;
		/** For the person's avatar. */
		seed?: string;
		text: string;
		time?: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Avatar from "../Avatar.svelte";
	import Banner from "../controls/Banner.svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import AgentMark from "../objects/AgentMark.svelte";
	import { agentMarkFor, agentName } from "../objects/agent-mark.ts";
	import LookingAtRow, { type LookingAtChip } from "./LookingAtRow.svelte";

	/**
	 * The Ask panel (Pane's `.p-askpanel` parts, plan W39): who answers, "Looking at" chips, the conversation, and the
	 * composer the page passes in. "Open in Chat" moves the conversation into Chat; "New chat" starts the next one.
	 */
	interface Props {
		/** The agent asked (`claude`). */
		agent: string;
		chips: readonly LookingAtChip[];
		lines: readonly AskLine[];
		loading?: boolean;
		/** A question is out and its answer has not come. */
		waiting?: boolean;
		error?: string | null;
		/** There is a conversation to move into Chat. */
		canOpen?: boolean;
		opening?: boolean;
		/** What the empty panel says it can do. */
		about?: string;
		ondrop?: (ref: string) => void;
		onrestore?: (ref: string) => void;
		onopenchat?: () => void;
		onnew?: () => void;
		/** The composer at the foot. */
		composer?: Snippet;
		/** The body's scroller, to keep the newest line in view. */
		body?: HTMLElement | null;
	}

	let { agent, chips, lines, loading = false, waiting = false, error = null, canOpen = false, opening = false, about = "this page", ondrop, onrestore, onopenchat, onnew, composer, body = $bindable(null) }: Props = $props();
</script>

<div class="ask" data-panel="ask">
	<div class="p-askpanel-head">
		<span class="p-askpanel-who"><AgentMark {...agentMarkFor(agent)} size="sm" />{agentName(agent)} <small>your agent</small></span>
		{#if canOpen}
			<Button variant="ghost" size="sm" icon="messages-square" loading={opening} onclick={onopenchat} data-ask="open-in-chat">Open in Chat</Button>
		{/if}
		<button type="button" class="p-ib sm" aria-label="New chat" title="New chat" onclick={onnew}><Icon name="square-pen" size={14} class="p-i" /></button>
	</div>
	<LookingAtRow {chips} {ondrop} {onrestore} />
	<div class="p-askpanel-body" bind:this={body} aria-live="polite">
		{#if error}
			<Banner tone="red">{error}</Banner>
		{/if}
		{#if loading && !lines.length}
			<div class="wait"><Spinner size={16} /></div>
		{:else if !lines.length}
			<p class="empty p-c3">Ask {agentName(agent)} about {about}: what changed, what to do next, or to draft something.</p>
		{/if}
		{#each lines as line (line.id)}
			<div class={["p-msg", { mine: !line.agent }]} data-message={line.agent ? "agent" : "person"}>
				{#if line.agent}<AgentMark {...agentMarkFor(agent)} size="sm" />{:else}<Avatar name={line.who} seed={line.seed ?? line.who} size={20} />{/if}
				<div class="p-msg-body">
					<div class="p-msg-meta"><b>{line.who}</b>{#if line.time}<span class="p-c3">{line.time}</span>{/if}</div>
					<p>{line.text}</p>
				</div>
			</div>
		{/each}
		{#if waiting}
			<div class="p-msg" data-message="waiting"><AgentMark {...agentMarkFor(agent)} size="sm" /><div class="p-msg-body p-c3">Thinking…</div></div>
		{/if}
	</div>
	{@render composer?.()}
</div>

<style>
	.ask {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
	}
	.ask :global(.p-composer) {
		margin: 0 10px 10px;
		flex: none;
	}
	.ask :global(.p-askpanel-head > .p-btn) {
		margin-left: auto;
	}
	.wait {
		display: flex;
		justify-content: center;
		padding: var(--s4);
	}
	.empty {
		margin: 0;
	}
	p {
		white-space: pre-wrap;
	}
</style>
