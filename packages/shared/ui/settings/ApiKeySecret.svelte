<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** The key's name, as it shows in the list. */
		name: string;
		/** The whole secret, shown this once. */
		secret: string;
		/** "Rotated": the old secret works until then. */
		graceUntil?: string | null;
		oncopy: () => void;
		/** "I saved it": the panel closes and the secret is gone from the page. */
		ondone: () => void;
	}

	let { name, secret, graceUntil = null, oncopy, ondone }: Props = $props();
</script>

<!-- A new API key's secret, the one time it is on screen. Yard keeps only its hash. -->
<div class="flex min-w-0 flex-col gap-[12px] rounded-panel border border-warn bg-warn-bg p-[14px]" data-api-key-secret>
	<div class="flex flex-col gap-[3px]">
		<span class="text-small font-semibold text-fg">Copy the key for “{name}”</span>
		<span class="text-small text-fg-muted">
			It is shown only now. Keep it in a password manager or your CI's secret store; anyone holding it can act as this key.
			{#if graceUntil}The previous secret keeps working until {graceUntil}.{/if}
		</span>
	</div>
	<code class="select-all break-all rounded-panel bg-bg p-[12px] font-mono text-small text-fg" data-api-key-value>{secret}</code>
	<div class="flex flex-wrap items-center gap-[8px]">
		<Button variant="secondary" size="sm" onclick={oncopy}><Icon name="copy" size={12} />Copy</Button>
		<span class="min-w-0 flex-1"></span>
		<Button variant="primary" size="sm" onclick={ondone}>I saved it</Button>
	</div>
</div>
