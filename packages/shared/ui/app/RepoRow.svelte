<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		/** `owner/name`. */
		fullName: string;
		description?: string | null;
		/** Private repositories show a lock, public ones a globe. */
		private: boolean;
		defaultBranch?: string;
		/** Action at the end of the row: a button, a menu, or a note such as "Connected". */
		trailing?: Snippet;
	}

	let { fullName, description, private: isPrivate, defaultBranch, trailing }: Props = $props();

	const owner = $derived(fullName.includes("/") ? fullName.slice(0, fullName.indexOf("/")) : "");
	const name = $derived(fullName.includes("/") ? fullName.slice(fullName.indexOf("/") + 1) : fullName);
</script>

<div class="flex items-center gap-[11px] px-[2px] py-[9px]">
	<span class="flex-none text-fg-muted" role="img" aria-label={isPrivate ? "Private" : "Public"} data-tip={isPrivate ? "Private" : "Public"}>
		{#if isPrivate}
			<Icon name="lock" size={16} />
		{:else}
			<Icon name="globe" size={16} />
		{/if}
	</span>
	<div class="flex min-w-0 flex-1 flex-col gap-[3px]">
		<!-- The name wraps (after the owner first) instead of being cut off; the branch tag moves to the next line. -->
		<div class="flex min-w-0 flex-wrap items-center gap-x-[8px] gap-y-[4px]">
			<span class="min-w-0 font-mono text-small text-fg [overflow-wrap:anywhere]" title={fullName}>{owner}{#if owner}/<wbr />{/if}{name}</span>
			{#if defaultBranch}<Tag class="max-w-[160px] overflow-hidden text-ellipsis font-mono">{defaultBranch}</Tag>{/if}
		</div>
		{#if description}<span class="truncate text-small text-fg-muted">{description}</span>{/if}
	</div>
	{#if trailing}<div class="flex flex-none items-center gap-[6px]">{@render trailing()}</div>{/if}
</div>
