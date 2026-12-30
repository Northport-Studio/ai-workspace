<script lang="ts">
	/* Webhooks: the mod's addresses and their kept calls (`ModWebhooks`) on the left, how they work on the right. */
	import ModWebhooks from "../ModWebhooks.svelte";
	import type { ModWebhooksState } from "../mod-webhooks.svelte.ts";
	import Pane from "./Pane.svelte";
	import "./mod-page.css";

	interface Props {
		model: ModWebhooksState;
		canEdit: boolean;
		onreport: (webhook: string) => void;
	}
	let { model, canEdit, onreport }: Props = $props();
</script>

<div class="mod-cols">
	<div class="mod-col">
		<ModWebhooks {model} {canEdit} {onreport} />
		{#if !model.hooks.length}<p class="mod-p dim">No webhooks. A setup step makes one for a system that can receive them.</p>{/if}
	</div>
	<div class="mod-col">
		<Pane title="How webhooks work">
			<p class="mod-p">Paste the address and its secret into the service. Each call is checked against the secret, kept, then goes on the bus, where views refresh and actions can start.</p>
			<p class="mod-p dim">A webhook that keeps refusing calls has Report broken beside it.</p>
		</Pane>
	</div>
</div>
