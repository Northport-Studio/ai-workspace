<script lang="ts" module>
	import type { ComponentProps } from "svelte";
	import type { IconName } from "../icons.ts";
	import type { ObjectType } from "../objects/types.ts";
	import type TurnRunCardT from "../runs/TurnRunCard.svelte";

	/** An object an answer names, drawn as an `ObjectChip` under its text. */
	export interface AskLineChip {
		type: ObjectType;
		id?: string;
		title: string;
		href?: string;
	}

	/** A button under an answer: "Apply", "Make item", "Open diff"… */
	export interface AskLineAction {
		label: string;
		icon?: IconName;
		primary?: boolean;
		onclick: () => void;
	}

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
		/** The objects the line names, as chips. */
		chips?: AskLineChip[];
		/** The runs the answer started, as run cards. */
		runs?: ComponentProps<typeof TurnRunCardT>[];
		/** Buttons under the answer. */
		actions?: AskLineAction[];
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
	import ModelPicker from "../objects/ModelPicker.svelte";
	import ObjectChip from "../objects/ObjectChip.svelte";
	import TurnRunCard from "../runs/TurnRunCard.svelte";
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
		/** The agent and account asked, as a picker in the head (`ModelPicker`); without it the head names the agent. */
		model?: ComponentProps<typeof ModelPicker> | null;
		/** Close the panel: the head's ✕. */
		onclose?: () => void;
		/**
		 * `agentpanel`: the panel of a run (Pane's `.p-agentpanel`), its head saying which run it is about (`subtitle`).
		 * `ask` (default): the right panel's Ask tab.
		 */
		variant?: "ask" | "agentpanel";
		/** Under the agent's name: the run or place the conversation is about. */
		subtitle?: string;
	}

	let {
		agent,
		chips,
		lines,
		loading = false,
		waiting = false,
		error = null,
		canOpen = false,
		opening = false,
		about = "this page",
		ondrop,
		onrestore,
		onopenchat,
		onnew,
		composer,
		body = $bindable(null),
		model = null,
		onclose,
		variant = "ask",
		subtitle,
	}: Props = $props();
</script>

<div class={["ask", variant === "agentpanel" && "p-agentpanel p-askpanel"]} data-panel="ask" data-variant={variant}>
	<div class="p-askpanel-head">
		{#if model}
			<ModelPicker {...model} />
			{#if subtitle}<small class="sub p-c3 p-ell" data-ask="subtitle">{subtitle}</small>{/if}
		{:else}
			<span class="p-askpanel-who"><AgentMark {...agentMarkFor(agent)} size="sm" />{agentName(agent)} <small class="p-ell" data-ask="subtitle">{subtitle ?? "your agent"}</small></span>
		{/if}
		{#if canOpen}
			<Button variant="ghost" size="sm" icon="messages-square" loading={opening} onclick={onopenchat} data-ask="open-in-chat">Open in Chat</Button>
		{/if}
		<button type="button" class={["p-ib sm", !canOpen && "p-ml-auto"]} aria-label="New chat" title="New chat" onclick={onnew}><Icon name="square-pen" size={14} class="p-i" /></button>
		{#if onclose}
			<button type="button" class="p-ib sm" aria-label="Close" title="Close" onclick={onclose} data-ask="close"><Icon name="x" size={14} class="p-i" /></button>
		{/if}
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
					{#if line.chips?.length}
						<div class="chips" data-ask-line="chips">
							{#each line.chips as c (c.type + (c.id ?? c.title))}<ObjectChip type={c.type} id={c.id} title={c.title} href={c.href} />{/each}
						</div>
					{/if}
					{#each line.runs ?? [] as run, i (i)}<TurnRunCard {...run} />{/each}
					{#if line.actions?.length}
						<div class="acts" data-ask-line="actions">
							{#each line.actions as a (a.label)}<Button variant={a.primary ? "primary" : "secondary"} size="sm" icon={a.icon} onclick={a.onclick}>{a.label}</Button>{/each}
						</div>
					{/if}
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
	.ask.p-agentpanel {
		border-left: 0;
	}
	.sub {
		min-width: 0;
		font-size: var(--text-sm);
	}
	.chips,
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 6px;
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
