<script lang="ts">
	import { TopBar, type Crumb } from "@yard/shared/ui";

	interface Props {
		mode: "title" | "crumbs";
		title: string;
	}

	let { mode, title }: Props = $props();
	const crumbs: Crumb[] = [{ label: "yard", href: "#", hue: 3 }, { label: "web", href: "#" }, { label: "Issues" }];
</script>

<TopBar title={mode === "title" ? title : undefined} crumbs={mode === "crumbs" ? crumbs : undefined}>
	{#snippet actions()}<button type="button" class="p-btn sm">Share</button>{/snippet}
</TopBar>
