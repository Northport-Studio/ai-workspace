<script lang="ts">
	/*
	 * The attach picker of a Linked panel, open while `linked.picking`: the place's own things (`own`) first, then
	 * the resources `@` offers.
	 */
	import { AttachPicker, type AttachItem } from "@yard/shared/ui";
	import { resourceMentions } from "#lib/chat/mentionables.ts";
	import { attachItems, resourceItems } from "./attach-items.ts";
	import type { LinkedState } from "./links.svelte.ts";

	interface Props {
		linked: LinkedState;
		/** What it attaches to, for the title. */
		target?: string;
		own?: readonly AttachItem[];
	}

	let { linked, target, own = [] }: Props = $props();

	const items = $derived(linked.picking ? attachItems(own, resourceItems(resourceMentions(null)), linked.key) : []);
</script>

{#if linked.picking}
	<AttachPicker {items} {target} attached={linked.attachedKeys} busyKey={linked.busyKey} error={linked.pickError} onpick={(item) => void linked.attachPicked(item.key)} onclose={() => linked.pick(false)} />
{/if}
