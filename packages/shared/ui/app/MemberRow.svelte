<script lang="ts">
	import type { Snippet } from "svelte";
	import Avatar from "../Avatar.svelte";

	interface Props {
		name: string;
		email: string;
		/** Seed for the avatar colour (user id); defaults to the name. */
		seed?: string;
		/** Role control or label at the end of the row. */
		trailing?: Snippet;
	}

	let { name, email, seed, trailing }: Props = $props();
</script>

<div class="flex items-center gap-[10px] px-[2px] py-[6px]">
	<Avatar {name} {seed} size={26} />
	<div class="flex min-w-0 flex-1 flex-col">
		<span class="truncate text-(length:--text-md)/(--lh) text-fg">{name}</span>
		<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{email}</span>
	</div>
	{@render trailing?.()}
</div>
