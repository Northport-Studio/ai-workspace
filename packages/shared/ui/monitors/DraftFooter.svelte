<script lang="ts">
	import Button from "../Button.svelte";
	import Status from "../Status.svelte";

	interface Props {
		/** How many values a person still has to give; none means it is ready. */
		missing: number;
		/** The person may turn it on or fill it in. */
		canEdit?: boolean;
		/** Being turned on. */
		busy?: boolean;
		onturnon?: () => void;
		/** "Open": the draft with "Needs you" beside it. */
		onopen?: () => void;
		class?: string;
	}

	let { missing, canEdit = false, busy = false, onturnon, onopen, class: klass = "" }: Props = $props();
</script>

<!-- The foot of a draft monitor: Ready with "Turn on", or what it still needs with "Open". One of the two, never both. -->
<div class={["flex min-w-0 items-center justify-between gap-2", klass]} data-draft-footer={missing ? "needs" : "ready"} data-nodrag>
	{#if missing}
		<Status label={`Needs ${missing} ${missing === 1 ? "value" : "values"}`} tone="warn" />
		<Button variant="secondary" size="sm" onclick={() => onopen?.()}>Open</Button>
	{:else}
		<Status label="Ready" tone="ok" icon="check" />
		{#if canEdit}
			<Button variant="secondary" size="sm" loading={busy} disabled={busy} onclick={() => onturnon?.()}>Turn on</Button>
		{:else}
			<Button variant="secondary" size="sm" onclick={() => onopen?.()}>Open</Button>
		{/if}
	{/if}
</div>
