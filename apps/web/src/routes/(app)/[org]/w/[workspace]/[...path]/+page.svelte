<script lang="ts">
	/*
	 * Any address of the workspace the app has no route for. A mod's page is drawn in its place by the layout's PageSlot
	 * (#lib/views/PageSlot.svelte), from the mods on here, so no mod needs a route of its own; this draws only when no
	 * mod on here, and none this build ships, has a page at the address.
	 */
	import { page } from "$app/state";
	import { Button, Icon } from "@yard/shared/ui";

	const home = $derived(`/${page.params.org}/w/${page.params.workspace}`);
</script>

<div class="flex flex-1 items-center justify-center p-6" data-no-page>
	<div class="flex max-w-[44ch] flex-col items-center gap-3 text-center">
		<Icon name="puzzle" size={24} />
		<h1 class="m-0 text-h3 font-semibold">No page here</h1>
		<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">No mod on in this workspace has a page at this address. A mod that had one may have been turned off or removed.</p>
		<div class="flex gap-2">
			<Button variant="primary" size="sm" href={home}>Home</Button>
			<Button size="sm" href={`${home}/mods`}>Mods</Button>
		</div>
	</div>
</div>
