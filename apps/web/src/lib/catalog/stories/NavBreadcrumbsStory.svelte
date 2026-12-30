<script lang="ts">
	import { Breadcrumbs, type Crumb } from "@yard/shared/ui";

	interface Props {
		depth: number;
		hue: boolean;
	}

	let { depth, hue }: Props = $props();
	const all = $derived<Crumb[]>([
		{ label: "yard", href: "#", hue: hue ? 3 : undefined },
		{ label: "web", href: "#" },
		{ label: "Issues", href: "#" },
		{ label: "Pane rollout" },
	]);
	const crumbs = $derived(all.slice(all.length - depth));
</script>

<Breadcrumbs items={crumbs} />
