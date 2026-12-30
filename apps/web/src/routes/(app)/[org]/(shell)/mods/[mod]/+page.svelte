<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { getShellState } from "#lib/shell/shell.svelte.ts";

	// A mod's own page (plan O32) is still the classic one, under a project's `/w/<slug>` (`?project=KEY`, else the
	// last in scope, else the first): go there.
	const shell = getShellState();
	$effect(() => {
		const projects = shell?.projects ?? [];
		const key = page.url.searchParams.get("project") ?? (shell && shell.linkScope !== "all" ? shell.linkScope : null);
		const project = projects.find((p) => p.key === key) ?? projects[0];
		if (project) void goto(`/${page.params.org}/w/${project.slug}/mods/${page.params.mod}`, { replaceState: true });
	});
</script>
