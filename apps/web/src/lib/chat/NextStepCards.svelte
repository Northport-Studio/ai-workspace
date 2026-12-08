<script lang="ts">
	/*
	 * An investigation's "Suggested next step" cards under the agent's reply, where its chat is shown beside the doc it
	 * answers in: the same three ways on as the bar over the doc, the suggested one first. Other cards of a reply are
	 * not drawn here.
	 */
	import ActionCard from "./ActionCard.svelte";
	import { CONTINUE, type ContinueAs, type InvestigationUi } from "#lib/workspace/investigation.svelte.ts";
	import type { ChatMessageDto } from "./chat.svelte.ts";

	interface Props {
		message: ChatMessageDto;
		/** False for viewers: the cards say what is offered, without buttons. */
		canAct: boolean;
		/** The open investigation, which the cards continue. */
		investigation: InvestigationUi;
	}

	let { message, canAct, investigation: investigationUi }: Props = $props();

	const steps = $derived(message.actions.flatMap((action) => (action.kind === "next" ? [action] : [])));
</script>

{#each steps as action, index (index)}
	{@const order = [...CONTINUE].sort((x, y) => Number(y.as === action.suggest) - Number(x.as === action.suggest))}
	<div class="contents" data-next-step={action.suggest}>
		<ActionCard
			state="offer"
			eyebrow="Suggested next step"
			title={action.title}
			text={action.why}
			error={investigationUi.error}
			actions={canAct && investigationUi.open ? order.map((item) => ({ id: item.as, label: item.label, primary: item.as === action.suggest })) : []}
			busy={investigationUi.busy?.split(":")[1] ?? null}
			onaction={(id) => void investigationUi.continueAs(id as ContinueAs, action.title)}
		/>
	</div>
{/each}
