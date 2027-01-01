<script lang="ts">
	import { Breadcrumbs, type Crumb } from "@yard/shared/ui";

	interface Props {
		depth: number;
		hue: boolean;
		/** Names too long for a phone's width: each takes an ellipsis, the chevrons stay. */
		long?: boolean;
	}

	let { depth, hue, long = false }: Props = $props();
	const all = $derived<Crumb[]>([
		{ label: long ? "Northport Studio client websites" : "yard", href: "#", hue: hue ? 3 : undefined },
		{ label: long ? "Resumable uploads for the big asset library" : "web", href: "#" },
		{ label: long ? "Docs and specs" : "Issues", href: "#" },
		{ label: long ? "Pane rollout across every page, phone first" : "Pane rollout" },
	]);
	const crumbs = $derived(all.slice(all.length - depth));
</script>

<Breadcrumbs items={crumbs} />
