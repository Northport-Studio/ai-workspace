<script lang="ts">
	import { VAT_NOTE } from "@yard/shared";
	import { PlanTable } from "@yard/shared/ui";
	import { plansDemo } from "./plans-demo.svelte.ts";

	const demo = plansDemo();
</script>

<div class="rounded-panel border border-line bg-surface p-[10px]" data-docs-plans>
	<PlanTable plans={demo.rows} updated={demo.updated} empty={demo.failed ? "The plans could not be loaded here. They are on the pricing page." : "Loading the plans…"} note={VAT_NOTE} />
</div>
