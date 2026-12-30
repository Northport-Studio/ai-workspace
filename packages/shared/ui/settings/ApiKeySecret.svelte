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
<div class="flex min-w-0 flex-col gap-3 rounded-(--r-3) border border-line bg-warn-bg p-4" data-api-key-secret>
	<div class="flex flex-col gap-1">
		<span class="text-(length:--text-md)/(--lh) font-semibold text-fg">Copy the key for “{name}”</span>
		<span class="text-(length:--text-md)/(--lh) text-fg">
			It is shown only now. Keep it in a password manager or your CI's secret store; anyone holding it can act as this key.
			{#if graceUntil}The previous secret keeps working until {graceUntil}.{/if}
		</span>
	</div>
	<code class="select-all break-all rounded-(--r-2) border border-line bg-(--panel) p-3 font-mono text-(length:--text-sm)/(--lh) text-fg" data-api-key-value>{secret}</code>
	<div class="flex flex-wrap items-center gap-2">
		<Button variant="secondary" size="md" onclick={oncopy}><Icon name="copy" size={16} />Copy</Button>
		<span class="min-w-0 flex-1"></span>
		<Button variant="primary" size="md" onclick={ondone}>I saved it</Button>
	</div>
</div>
