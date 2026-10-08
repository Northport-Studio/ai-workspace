<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import Pill from "../Pill.svelte";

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
</script>

<div class="flex items-center gap-[11px] px-[2px] py-[9px]">
	<span class="flex-none text-fg-muted" role="img" aria-label={isPrivate ? "Private" : "Public"} title={isPrivate ? "Private" : "Public"}>
		{#if isPrivate}
			<Icon name="lock" size={15} />
		{:else}
			<!-- The globe is not in the shared icon set. -->
			<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M8 14A6 6 0 108 2a6 6 0 000 12zM2 8h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12" />
			</svg>
		{/if}
	</span>
	<div class="flex min-w-0 flex-1 flex-col gap-[3px]">
		<div class="flex min-w-0 items-center gap-[8px]">
			<span class="min-w-0 truncate font-mono text-small text-fg" title={fullName}>{fullName}</span>
			{#if defaultBranch}<Pill class="max-w-[120px] overflow-hidden text-ellipsis">{defaultBranch}</Pill>{/if}
		</div>
		{#if description}<span class="truncate text-small text-fg-muted">{description}</span>{/if}
	</div>
	{#if trailing}<div class="flex flex-none items-center gap-[6px]">{@render trailing()}</div>{/if}
</div>
