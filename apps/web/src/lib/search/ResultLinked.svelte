<script lang="ts">
	/*
	 * The Linked panel of a search row, the same in Search and in Files: what the thing links to, what links to it, what
	 * is attached (by a drop or the picker, and detached), and its comment threads.
	 */
	import type { SearchResult } from "@yard/shared/contract";
	import type { LinkedRow } from "@yard/shared/ui";
	import { EntityLinked } from "#lib/links/entity-linked.svelte.ts";
	import EntityLinkedPanel from "#lib/links/EntityLinkedPanel.svelte";

	interface Props {
		workspaceId: string;
		/** The thing: a search row, or a Files row as `file:<path>`. */
		result: Pick<SearchResult, "ref" | "title">;
		/** Titles of the other ends, where the list knows them. */
		titles?: (key: string) => string | undefined;
		canEdit: boolean;
		me: string;
		toast?: (text: string) => void;
		onopen?: (row: LinkedRow) => void;
		class?: string;
	}

	let { workspaceId, result, titles, canEdit, me, toast, onopen, class: klass = "" }: Props = $props();

	let entity = $state.raw<EntityLinked | null>(null);
	$effect(() => {
		const next = new EntityLinked(workspaceId, result.ref, { label: () => result.title, titles: (key) => titles?.(key), toast });
		entity = next;
		const stop = next.start();
		return () => {
			stop();
			if (entity === next) entity = null;
		};
	});
</script>

{#if entity}
	<EntityLinkedPanel state={entity} title={result.title || "Untitled"} {canEdit} {me} {onopen} class={klass} />
{/if}
