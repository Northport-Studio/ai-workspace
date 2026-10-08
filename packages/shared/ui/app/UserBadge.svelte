<script lang="ts">
	import Avatar from "../Avatar.svelte";

	interface Props {
		name: string;
		/** Role in the organization: Admin, Member. */
		role: string;
		/** Seed for the avatar colour (user id); defaults to the name. */
		seed?: string;
		onclick?: () => void;
	}

	let { name, role, seed, onclick }: Props = $props();
</script>

{#snippet body()}
	<Avatar {name} {seed} size={26} />
	<span class="flex min-w-0 flex-col">
		<span class="truncate text-small text-fg">{name}</span>
		<span class="truncate text-small text-fg-muted">{role}</span>
	</span>
{/snippet}

{#if onclick}
	<button type="button" {onclick} class="flex w-full items-center gap-[10px] rounded-panel border-none bg-transparent p-[8px] text-left transition-colors duration-100 hover:bg-surface-hover">
		{@render body()}
	</button>
{:else}
	<div class="flex items-center gap-[10px] p-[8px]">{@render body()}</div>
{/if}
