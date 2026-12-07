<script lang="ts">
	/*
	 * In place of a page of one of Yard's features whose mod is off here (plan 05): what is off, that nothing was
	 * removed, and the way to the mod to turn it on again. `no-page`: the mod that is on (a copy) declares no page view.
	 */
	import { FEATURE_DEFS, featureOffMessage, type FeatureKey } from "@yard/shared/mod";
	import { Button, Icon } from "@yard/shared/ui";

	interface Props {
		feature: FeatureKey;
		base: string;
		reason?: "off" | "no-page";
	}
	let { feature, base, reason = "off" }: Props = $props();
	const def = $derived(FEATURE_DEFS[feature]);
</script>

<div class="flex flex-1 items-center justify-center p-6" data-feature-off={feature}>
	<div class="flex max-w-[44ch] flex-col items-center gap-3 text-center">
		<Icon name="puzzle" size={24} />
		{#if reason === "no-page"}
			<h1 class="m-0 text-h3 font-semibold">{def.name} has no page here</h1>
			<p class="m-0 text-body text-fg-muted">The {def.name} mod that is on here has no page view (views/page.json). Its other parts still work.</p>
		{:else}
			<h1 class="m-0 text-h3 font-semibold">{def.name} is off</h1>
			<p class="m-0 text-body text-fg-muted">{featureOffMessage(feature)}</p>
		{/if}
		<Button variant="primary" size="sm" href={`${base}/mods/${def.mod}`}>Open the {def.name} mod</Button>
	</div>
</div>
