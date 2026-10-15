<script lang="ts">
	import { onMount } from "svelte";
	import { VAT_NOTE } from "@yard/shared";
	import { PlanTable } from "@yard/shared/ui";
	import { planRows, PublicPlans, updatedText } from "#lib/state/public-plans.svelte.ts";

	// Not sample data: the plans this instance sells, from `GET /v1/plans`, so the page follows Admin → Plans.
	const catalog = new PublicPlans();
	onMount(() => void catalog.load());
</script>

<div class="rounded-panel border border-line bg-surface p-[10px]" data-docs-plans>
	<PlanTable plans={planRows(catalog.list)} updated={updatedText(catalog.list)} empty={catalog.failed ? "The plans could not be loaded here. They are on the pricing page." : "Loading the plans…"} note={VAT_NOTE} />
</div>
