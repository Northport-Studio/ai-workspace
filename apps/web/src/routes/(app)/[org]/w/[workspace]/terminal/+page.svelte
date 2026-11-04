<script lang="ts">
	/* An address from before the terminal was a panel under the work: the panel opens, on the project it named or on Home. */
	import { onMount } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	onMount(() => {
		const base = `/${page.params.org}/w/${page.params.workspace}`;
		const project = page.url.searchParams.get("project");
		if (page.url.searchParams.get("view") === "git") session.openGit();
		else session.openTerminal();
		void goto(project ? `${base}/c/${encodeURIComponent(project)}` : base, { replaceState: true });
	});
</script>
