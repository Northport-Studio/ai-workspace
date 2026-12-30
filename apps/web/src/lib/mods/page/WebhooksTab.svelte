<script lang="ts">
	/* Webhooks: the mod's addresses and their kept calls (`ModWebhooks`) on the left, how they work on the right. */
	import ModWebhooks from "../ModWebhooks.svelte";
	import type { ModWebhooksState } from "../mod-webhooks.svelte.ts";
	import Pane from "./Pane.svelte";

	interface Props {
		model: ModWebhooksState;
		canEdit: boolean;
		onreport: (webhook: string) => void;
	}
	let { model, canEdit, onreport }: Props = $props();
</script>

<div class="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
	<div class="flex min-w-0 flex-col gap-4">
		<ModWebhooks {model} {canEdit} {onreport} />
		{#if !model.hooks.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No webhooks. A setup step makes one for a system that can receive them.</p>{/if}
	</div>
	<div class="flex min-w-0 flex-col gap-4">
		<Pane title="How webhooks work">
			<p class="m-0 text-(length:--text-sm)/(--lh)">Paste the address and its secret into the service. Each call is checked against the secret, kept, then goes on the bus, where views refresh and actions can start.</p>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">A webhook that keeps refusing calls has Report broken beside it.</p>
		</Pane>
	</div>
</div>
