<script lang="ts">
	/* A second opinion in the feed: its child chat is read here, and its answer is the card's body. */
	import { Composer, SecondOpinionCard } from "@yard/shared/ui";
	import { untrack } from "svelte";
	import { agentName } from "./agent-choice.svelte.ts";
	import AgentReply from "./AgentReply.svelte";
	import type { ChatController } from "./chat.svelte.ts";
	import type { Together } from "./together.svelte.ts";

	interface Props {
		together: Together;
		/** The chat it hangs off. */
		parent: ChatController;
		child: ChatController;
		stage: "asked" | "answered" | "sent" | "dismissed";
		/** Its own agent, who has not seen it. */
		first: string;
		fileHref?: (text: string) => string | null;
		fileSrc?: (path: string) => string | null;
	}

	let { together, parent, child, stage, first, fileHref, fileSrc }: Props = $props();

	$effect(() => {
		const current = child;
		if (!current.loaded) untrack(() => void current.load());
	});
	const answer = $derived(child.messages.findLast((message) => message.role === "agent" && message.text.trim()));
	const provider = $derived(answer?.agent?.provider ?? "");
	// The answer can arrive before the parent's line says so.
	const shown = $derived(stage === "asked" && answer && !child.running ? "answered" : stage);
	let following = $state(false); // ui-state: the follow-up field is open
	let text = $state(""); // ui-state: the follow-up's draft
	const busy = $derived(!!together.busy);
	async function sendFollowUp() {
		if (!parent.id || !child.id || !text.trim()) return;
		if (await together.followUp(parent.id, child.id, text.trim())) {
			text = "";
			following = false;
		}
	}
</script>

<SecondOpinionCard agent={{ provider, name: provider ? agentName(provider) : "another agent" }} {first} state={shown} {busy} onsend={() => parent.id && child.id && void together.send(parent.id, child.id)} onfollowup={() => (following = !following)} ondismiss={() => parent.id && child.id && void together.dismiss(parent.id, child.id)}>
	{#if answer}<AgentReply text={answer.text} {fileHref} {fileSrc} version={answer.id} />{/if}
	{#if following}
		<Composer variant="question" value={text} rows={2} placeholder="Ask a follow-up" canSend={!!text.trim() && !busy} oninput={(value) => (text = value)} onsend={() => void sendFollowUp()} ariaLabel="Ask a follow-up" sendLabel="Send" />
	{/if}
</SecondOpinionCard>
