<script lang="ts">
	/*
	 * Publish a mod to GitHub (prototype "mod-publish"): where it goes, who can install it, the version, what's new, its
	 * files, the checks, and the release. Logic: `#lib/mods/publish/publish-page.svelte.ts`.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import PublishPage from "#lib/mods/publish/PublishPage.svelte";
	import { PublishPageState } from "#lib/mods/publish/publish-page.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	const modsHref = $derived(`/${page.params.org}/w/${page.params.workspace}/mods`);
	const modId = $derived(page.params.mod ?? "");
	const projectId = $derived(page.url.searchParams.get("project"));
	$effect(() => untrack(() => session.setView("mods")));

	const model = $derived(new PublishPageState(workspace.id, modId, projectId));
	$effect(() => void model.load());
</script>

<svelte:head><title>Publish {model.mod?.name ?? modId} · Mods · {workspace.name} · Yard</title></svelte:head>

<PublishPage {model} {modsHref} ondone={() => void goto(`${modsHref}/${modId}`)} />
