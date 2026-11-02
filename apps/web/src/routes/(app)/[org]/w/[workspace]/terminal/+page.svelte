<script lang="ts">
	/* More → Terminal: the workspace's terminals and worktrees, or a project's terminals (`?project=<slug>`), as a tab. */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import TerminalPage from "#lib/terminal/TerminalPage.svelte";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const panel = $derived(page.url.searchParams.get("view") === "git" ? ("git" as const) : ("terminal" as const));
	$effect(() => untrack(() => session.setView("terminal")));
</script>

<svelte:head><title>Terminal · {session.workspace?.name} · Yard</title></svelte:head>

<TerminalPage {session} {panel} project={page.url.searchParams.get("project")} {base} />
