<script lang="ts">
	/*
	 * A mention inside a chat message: a file, a doc, a block, a repository, a monitor or a person, as a highlighted
	 * chip. The same markup as `mentionChipHtml` (agent replies): the feed finds it by `data-mention` and shows its card.
	 */
	import Icon from "../Icon.svelte";
	import { mentionChipAttrs, type MentionChipProps } from "../mention-chip.ts";

	interface Props {
		chip: MentionChipProps;
	}

	let { chip }: Props = $props();

	const attrs = $derived(mentionChipAttrs(chip));
	const person = $derived(chip.kind === "person");
</script>

{#if attrs.href}
	<a {...attrs}>{#if !person}<Icon name={chip.icon} size={14} />{/if}<span class="mention-chip-text">{person ? "@" : ""}{chip.label}</span></a>
{:else}
	<span {...attrs}>{#if !person}<Icon name={chip.icon} size={14} />{/if}<span class="mention-chip-text">{person ? "@" : ""}{chip.label}</span></span>
{/if}
