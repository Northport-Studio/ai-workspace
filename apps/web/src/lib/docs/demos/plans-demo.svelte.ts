/** The docs' plan table. Call while the component starts. */
import { onMount } from "svelte";
import { planRows, PublicPlans, updatedText } from "#lib/state/public-plans.svelte.ts";

export function plansDemo() {
	// Not sample data: the plans this instance sells, from `GET /v1/plans`, so the page follows Admin → Plans.
	const catalog = new PublicPlans();
	onMount(() => void catalog.load());
	return {
		get rows() { return planRows(catalog.list); },
		get updated() { return updatedText(catalog.list); },
		get failed() { return catalog.failed; },
	};
}
