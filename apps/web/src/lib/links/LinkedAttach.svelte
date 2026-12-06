<script lang="ts">
	/*
	 * The attach picker of a Linked panel, open while `linked.picking`: the place's own things (`own`) first, then
	 * everything under Resources as the sidebar lists it, the same list `@` offers.
	 */
	import { AttachPicker, type AttachItem } from "@yard/shared/ui";
	import { resourceMentions } from "#lib/chat/mentionables.ts";
	import { useSidebar } from "#lib/workspace/sidebar.svelte.ts";
	import { attachItems, kindItems, resourceItems } from "./attach-items.ts";
	import type { LinkedState } from "./links.svelte.ts";

	interface Props {
		linked: LinkedState;
		/** What it attaches to, for the title. */
		target?: string;
		own?: readonly AttachItem[];
	}

	let { linked, target, own = [] }: Props = $props();

	const sidebar = useSidebar();
	const items = $derived.by(() => {
		if (!linked.picking) return [];
		const side = sidebar();
		const projects = kindItems("project", "Projects", side?.projects ?? []);
		return attachItems(own, [...resourceItems(resourceMentions(side ? { kinds: side.kinds, folders: side.mentionFolders } : null)), ...projects], linked.key);
	});
</script>

{#if linked.picking}
	<AttachPicker {items} {target} attached={linked.attachedKeys} busyKey={linked.busyKey} error={linked.pickError} onpick={(item) => void linked.attachPicked(item.key)} onclose={() => linked.pick(false)} />
{/if}
