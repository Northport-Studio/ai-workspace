<script lang="ts">
	/*
	 * What a switchable feature's page shows while the feature is off where the page is (Settings › Features, spec
	 * D5): it says so, that its data is kept, and links to the switch. Stateless: the page decides when to draw it.
	 */
	import { FEATURE_DEFS, type FeatureKey } from "@yard/shared/mod";
	import { Button, EmptyState } from "@yard/shared/ui";
	import type { IconName } from "@yard/shared/ui/icons.ts";

	interface Props {
		feature: FeatureKey;
		/** Where Settings › Features is for this page: the project's when the page is a project's. */
		settingsHref: string;
		icon?: IconName;
	}

	let { feature, settingsHref, icon = "settings-2" }: Props = $props();
	const def = $derived(FEATURE_DEFS[feature]);
</script>

<EmptyState size="page" {icon} title={`${def.name} is off`} data={{ "data-feature-off": feature }}>
	{def.name} is turned off here. Nothing it kept was removed; turn it back on in Settings › Features.
	{#snippet action()}<Button href={settingsHref}>Open Settings › Features</Button>{/snippet}
</EmptyState>
