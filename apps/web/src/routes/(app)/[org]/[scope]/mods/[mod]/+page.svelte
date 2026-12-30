<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { getShellState } from "#lib/shell/shell.svelte.ts";

	// A mod's own page (plan O32) is still the classic one, under the project's `/w/<slug>`: go there.
	const shell = getShellState();
	$effect(() => {
		const project = shell?.projects.find((p) => p.key === page.params.scope);
		if (project) void goto(`/${page.params.org}/w/${project.slug}/mods/${page.params.mod}${page.url.search}`, { replaceState: true });
	});
</script>
