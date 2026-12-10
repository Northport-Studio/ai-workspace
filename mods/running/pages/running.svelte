<script lang="ts">
	/* Running: everything the workspace's agents left running, on every computer (lib/running). */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import RunningPage from "@yard/web/lib/running/RunningPage.svelte";
	import { RunningState } from "@yard/web/lib/running/running.svelte.ts";
	import { connectUrl } from "@yard/web/lib/runners/settings-param.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => untrack(() => session.setView("running")));

	// svelte-ignore state_referenced_locally
	const running = new RunningState(session);
	$effect(() => {
		void workspace.id;
		return untrack(() => running.start());
	});
</script>

<svelte:head><title>Running · {workspace.name} · Yard</title></svelte:head>

<RunningPage {running} workspaceId={workspace.id} {base} connectHref={connectUrl(page.url.href, true, workspace.id)} />
