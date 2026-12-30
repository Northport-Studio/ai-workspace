<script lang="ts">
	/*
	 * Asks about a port that just started listening in a project's box (docs/previews.md, Publishing a port): publish
	 * it at an address of its own, or open it privately. It sits under the chat's background work, never over the
	 * chat; × dismisses it for this port, "Don't ask in this project" for every port of the project.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		port: number;
		/** Absent: no Publish… (nothing could publish it; the private preview still opens). */
		onpublish?: () => void;
		/** Absent: no Open privately (previews are not set up). */
		onopen?: () => void;
		ondismiss: () => void;
		onquiet: () => void;
	}

	let { port, onpublish, onopen, ondismiss, onquiet }: Props = $props();
</script>

<div class="flex flex-col gap-2 rounded-(--r-3) border border-line bg-bg-subtle p-3" role="status" data-port-notice={port}>
	<div class="flex items-start gap-2">
		<Icon name="globe" size={16} class="mt-0.5 flex-none text-(--text-2)" />
		<div class="flex min-w-0 flex-1 flex-col gap-0.5">
			<span class="text-(length:--text-sm)/(--lh) font-semibold text-fg">Port {port} is listening in the box</span>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">It opens privately for people of this project. Publish it to give it an address of its own on a hosting computer, for your team or for anyone.</span>
		</div>
		<button type="button" class="flex size-7 flex-none cursor-pointer items-center justify-center rounded-(--r-2) border-0 bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg" aria-label="Dismiss" data-port-notice-dismiss onclick={ondismiss}><Icon name="x" size={14} /></button>
	</div>
	<div class="flex flex-wrap items-center gap-2 pl-6">
		{#if onpublish}
			<span class="contents" data-port-notice-publish><Button size="sm" onclick={onpublish}><Icon name="globe" size={14} />Publish…</Button></span>
		{/if}
		{#if onopen}
			<span class="contents" data-port-notice-open><Button size="sm" variant="ghost" onclick={onopen}><Icon name="external-link" size={14} />Open privately</Button></span>
		{/if}
		<span class="flex-1"></span>
		<button type="button" class="cursor-pointer border-0 bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline underline-offset-2 hover:text-fg" data-port-notice-quiet onclick={onquiet}>Don't ask in this project</button>
	</div>
</div>
