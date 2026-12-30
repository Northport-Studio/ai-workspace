<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { ObjectType } from "../objects/types.ts";

	/** A chip of what the Ask panel sees: an entity key (`item:ENG-12`), its label, and its key or icon. */
	export interface LookingAtChip {
		ref: string;
		label: string;
		id?: string;
		icon?: IconName;
		/** Left out of the next question (shown struck, with Put back). */
		dropped?: boolean;
	}

	const TYPES: Record<string, ObjectType> = { item: "issue", doc: "doc", file: "file", run: "run", conversation: "message", inbox: "message", person: "person", user: "person", canvas: "canvas", flow: "flow", app: "app", test: "test" };
	/** The chip kind of an entity key. */
	export const lookingAtType = (ref: string): ObjectType => TYPES[ref.split(":")[0] ?? ""] ?? "issue";
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import ObjectChip from "../objects/ObjectChip.svelte";

	/**
	 * "Looking at" (Pane's `.p-askpanel-ctx`): the chips the next question is about, each removable for that question.
	 * Nothing registered: "Looking at this page".
	 */
	interface Props {
		chips: readonly LookingAtChip[];
		ondrop?: (ref: string) => void;
		onrestore?: (ref: string) => void;
	}

	let { chips, ondrop, onrestore }: Props = $props();
</script>

<div class="p-askpanel-ctx" data-ask="looking-at">
	<span>Looking at</span>
	{#each chips as c (c.ref)}
		{#if c.dropped}
			<button type="button" class="p-chip dropped" data-ref={c.ref} title="Put it back" onclick={() => onrestore?.(c.ref)}>
				<Icon name="undo-2" class="p-i sm" /><span class="p-chip-title">{c.id ?? c.label}</span>
			</button>
		{:else}
			<ObjectChip type={lookingAtType(c.ref)} id={c.id} title={c.label} icon={c.icon} data-ref={c.ref} onremove={ondrop ? () => ondrop(c.ref) : undefined} />
		{/if}
	{:else}
		<span class="p-c2">this page</span>
	{/each}
</div>

<style>
	.dropped {
		border: 0;
		cursor: pointer;
		font: inherit;
		opacity: 0.6;
		text-decoration: line-through;
	}
</style>
