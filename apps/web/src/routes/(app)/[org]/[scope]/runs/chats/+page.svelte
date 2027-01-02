<script lang="ts">
	/*
	 * Runs › Chats: `/[org]/[scope]/runs/chats`, the agent chats of every project in `all`, or of one: who works on
	 * what right now, and the recent ones. The page makes `AgentChats` (`#lib/runs/agent-chats.svelte.ts`).
	 */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { PageShell } from "@yard/shared/ui";
	import { scopeOf } from "#lib/files/scope.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { attachedPath } from "#lib/chat/attached.svelte.ts";
	import { AgentChats } from "#lib/runs/agent-chats.svelte.ts";
	import AgentChatsList from "#lib/runs/AgentChatsList.svelte";
	import RunsTabs from "#lib/runs/RunsTabs.svelte";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const ids = $derived(project ? [project.id] : scopes.projects.map((p) => p.id));
	const chats = new AgentChats(() => ({ org: org.org?.id ?? null, project: project?.id ?? null, projects: ids }));
	const projectOf = (id: string) => scopes.projects.find((p) => p.id === id);
	const scopeFor = (id: string) => {
		const p = projectOf(id);
		return p ? scopeOf(p) : scope;
	};

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!org.org?.id || !scopes.loaded || project === undefined) return;
		void ids.join();
		return untrack(() => chats.start());
	});
</script>

<svelte:head><title>Agent chats · {project ? project.name : "All projects"}</title></svelte:head>

<PageShell title="Runs">
	{#snippet bar()}
		<RunsTabs org={slug} {scope} current="chats" />
	{/snippet}
	<AgentChatsList
		{chats}
		href={(c) => `/${slug}/chat/agent/${c.id}`}
		aboutHref={(c, a) => `/${slug}/${scopeFor(c.projectId)}/${attachedPath(a)}`}
		projectName={project ? undefined : (id) => projectOf(id)?.name ?? null}
	/>
</PageShell>
