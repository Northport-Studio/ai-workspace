<script lang="ts">
	import { Spinner } from "@yard/shared/ui";

	interface Props {
		heading: string;
		text?: string | null;
		loading?: boolean;
		href?: string;
		linkLabel?: string;
	}

	let { heading, text = null, loading = false, href, linkLabel }: Props = $props();
</script>

<div class="flex flex-col gap-4" data-status-message>
	<h1 class="m-0 text-h2 font-semibold sm:text-h1">{heading}</h1>
	{#if loading}<Spinner size={18} />{/if}
	{#if text}<p class="m-0 text-body text-fg-muted">{text}</p>{/if}
	{#if href && linkLabel}<a class="text-small text-accent-text underline-offset-2 hover:underline" {href}>{linkLabel}</a>{/if}
</div>
