<script lang="ts">
	/*
	 * The confirms a project context asks for from wherever it is asked (a row's ⋯ menu, Settings → Projects): a
	 * run's Close and Delete forever, and the question about its unmerged monitors. Mounted once per context, where its
	 * page draws it (the canvas page, a project's settings). Logic: `ProjectConfirms`.
	 */
	import ProjectConfirmsView from "#lib/container/ProjectConfirms.svelte";
	import { ProjectConfirms } from "#lib/container/project-confirms.svelte.ts";
	import type { ProjectContext } from "#lib/project/project-context.svelte.ts";

	let { session }: { session: ProjectContext } = $props();

	const confirms = new ProjectConfirms(() => session);
</script>

<ProjectConfirmsView {confirms} />
