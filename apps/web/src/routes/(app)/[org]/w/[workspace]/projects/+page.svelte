<script lang="ts">
	/*
	 * Projects: every open project of the workspace grouped by what it needs, the merge queue and the done ones. A
	 * project's own page is `c/<slug>`.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, PageHeader } from "@yard/shared/ui";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import ProjectsList from "#lib/workspace/ProjectsList.svelte";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	const open = $derived(session.containers.length);
	const needsYou = $derived(session.containers.filter((container) => container.agentState === "awaiting_input").length);

	$effect(() => untrack(() => session.setView("projects")));
</script>

<svelte:head><title>Work · {workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="projects">
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[820px] flex-col gap-6 px-10 pb-16 pt-8 max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			<PageHeader bold title="Projects" leadData={{ "data-projects-lead": "" }} description={open === 0 ? "Each piece of work is a project: an agent in its own branch, with its spec and its chat." : `${open} open${needsYou ? `, ${needsYou} ${needsYou === 1 ? "needs" : "need"} you` : ""}. Each one is an agent in its own branch, with its spec and its chat.`} action={session.canEdit ? newWork : undefined} />
			{#snippet newWork()}<span class="flex flex-none" data-new-project><Button variant="primary" onclick={() => void goto(base)}>New project</Button></span>{/snippet}
			<ProjectsList {session} showClosed={page.url.searchParams.has("closed")} showQueue={page.url.searchParams.has("queue")} />
		</div>
	</div>
</div>
