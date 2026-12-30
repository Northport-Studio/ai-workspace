<script lang="ts">
	/*
	 * Another agent's answer, in a thread of its own. The first agent has not seen it until Send to it; Ask a follow-up
	 * goes on with the same agent, and Dismiss closes it.
	 */
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Spinner from "../Spinner.svelte";
	import AgentLogo from "../resource/AgentLogo.svelte";

	interface Props {
		agent: { provider: string; name: string };
		/** Who has not seen it: the chat's own agent. */
		first: string;
		state: "asked" | "answered" | "sent" | "dismissed";
		busy?: boolean;
		/** The answer. */
		children: Snippet;
		onsend?: () => void;
		onfollowup?: () => void;
		ondismiss?: () => void;
	}

	let { agent, first, state, busy = false, children, onsend, onfollowup, ondismiss }: Props = $props();
</script>

<section class="overflow-hidden rounded-(--r-3) border border-line-strong" data-second-opinion={state} aria-label="Second opinion from {agent.name}">
	<header class="flex min-w-0 items-center gap-2 border-b border-line-strong bg-(--hover) px-3 py-2 text-(length:--text-sm)/(--lh)">
		<AgentLogo provider={agent.provider} size={18} />
		<span class="min-w-0 flex-1 truncate font-medium text-fg">Second opinion from {agent.name}</span>
		<span class="flex-none text-(--text-2)" data-second-opinion-seen>{state === "sent" ? `Sent to ${first}` : state === "dismissed" ? "Dismissed" : `${first} has not seen this`}</span>
	</header>
	<div class="flex flex-col gap-2 px-3 py-2.5">
		{#if state === "asked"}<span class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner size={12} />Asking {agent.name}…</span>{:else}{@render children()}{/if}
	</div>
	{#if state === "answered"}
		<footer class="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2">
			{#if onsend}<Button size="sm" disabled={busy} onclick={onsend}><span data-second-opinion-send>Send to {first}</span></Button>{/if}
			{#if onfollowup}<Button size="sm" disabled={busy} onclick={onfollowup}><span data-second-opinion-follow>Ask a follow-up</span></Button>{/if}
			{#if ondismiss}<Button size="sm" variant="ghost" disabled={busy} onclick={ondismiss}><span data-second-opinion-dismiss>Dismiss</span></Button>{/if}
		</footer>
	{/if}
</section>
