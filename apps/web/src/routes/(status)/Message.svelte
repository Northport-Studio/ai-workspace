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

<div class="p-vstack items-start gap-4" data-status-message>
	<h1 class="status-h1">{heading}</h1>
	{#if loading}<Spinner size={18} />{/if}
	{#if text}<p class="status-lead">{text}</p>{/if}
	{#if href && linkLabel}<a class="p-link text-(length:--text-sm)" {href}>{linkLabel}</a>{/if}
</div>
