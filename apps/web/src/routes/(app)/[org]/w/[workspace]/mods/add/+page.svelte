<script lang="ts">
	/*
	 * Add a mod (prototype "mod-install"): find a published mod, open a GitHub repo at a tag, branch or commit, pick its
	 * mods and install them for me, this project (opened with `?project=`), the workspace or the org. Logic:
	 * `#lib/mods/add/add-mod.svelte.ts`.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import AddMod from "#lib/mods/add/AddMod.svelte";
	import { AddModState } from "#lib/mods/add/add-mod.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	const modsHref = $derived(`/${page.params.org}/w/${page.params.workspace}/mods`);
	const projectId = $derived(page.url.searchParams.get("project"));
	const projectName = $derived(projectId ? (session.containers.find((c) => c.id === projectId)?.title ?? "the project") : null);
	$effect(() => untrack(() => session.setView("mods")));

	const model = $derived(new AddModState(workspace.id, projectId));
</script>

<svelte:head><title>Add a mod · Mods · {workspace.name} · Yard</title></svelte:head>

<AddMod {model} {modsHref} {projectName} canEdit={session.canEdit} ondone={() => void goto(modsHref)} oncopy={(id) => void goto(`${modsHref}/${id}/edit`)} />
