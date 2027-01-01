<script lang="ts">
	import { QuotedMessage } from "@yard/shared/ui";
	let { loading = false, missing = false, removable = false }: { loading?: boolean; missing?: boolean; removable?: boolean } = $props();
</script>

<div class="max-w-[460px]">
	<QuotedMessage author="Mara Lind" where="#launch" when="2h ago" excerpt="Can we move the pricing page live on the 16th? Checkout needs the new prices from the first visit." href="#message" {loading} {missing} onremove={removable ? () => {} : undefined} />
	<p class="text-(length:--text-md)/(--lh) text-fg">Yes — I'll switch the flag on the 16th at 9:00.</p>
</div>
