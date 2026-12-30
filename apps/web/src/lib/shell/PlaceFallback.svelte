<script lang="ts">
	import { Button, EmptyState } from "@yard/shared/ui";
	import type { Place } from "./places.ts";

	/**
	 * A place of the shell whose page comes in a later step of the rewrite: what it will hold, and the way to it in
	 * the classic view meanwhile.
	 */
	interface Props {
		place: Place;
		scopeName: string;
		/** The same place in the classic view. */
		classic: string;
	}

	let { place, scopeName, classic }: Props = $props();
</script>

<div class="fallback">
	<EmptyState size="page" icon={place.icon} title={place.label}>
		{place.label} for {scopeName} opens in the classic view for now.
		{#snippet action()}<Button variant="secondary" href={classic}>Open in the classic view</Button>{/snippet}
	</EmptyState>
</div>

<style>
	.fallback {
		display: grid;
		place-items: center;
		min-height: 100%;
		padding: var(--s6);
	}
</style>
