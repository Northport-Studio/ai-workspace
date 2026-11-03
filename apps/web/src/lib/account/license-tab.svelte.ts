import { onMount } from "svelte";
import { page } from "$app/state";
import { MyLicenseState } from "#lib/state/billing.svelte.ts";

/** Account → License: your licenses, read again when Stripe's checkout sends you back. Call while the tab starts. */
export function licenseTab() {
	const mine = new MyLicenseState();

	onMount(() => {
		void mine.load();
		// Back from Stripe's checkout: the webhook makes the license within seconds.
		if (page.url.searchParams.get("checkout") !== "done") return;
		const timer = setTimeout(() => void mine.load(), 2500);
		return () => clearTimeout(timer);
	});

	return { mine };
}
