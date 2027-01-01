<script lang="ts">
	/* Project → General → Logo: taken from a repository's owner on GitHub, uploaded, or a picture in Files. */
	import { Avatar, Button, Menu, MenuItem } from "@yard/shared/ui";
	import type { Workspace as WorkspaceDto } from "@yard/shared/contract";
	import { api, unwrap } from "#lib/api.ts";
	import { WorkspaceLogo } from "./logo.svelte.ts";

	interface Props {
		projectId: string;
		canEdit: boolean;
	}

	let { projectId, canEdit }: Props = $props();

	let project = $state.raw<WorkspaceDto | null>(null); // the project as the API last answered it
	// svelte-ignore state_referenced_locally
	const logo = new WorkspaceLogo(projectId, (next) => (project = next));
	let githubAnchor = $state<HTMLElement | null>(null); // ui-state: the menu is open, hanging from this element
	let githubOpen = $state(false); // ui-state: the GitHub picker is open
	let picker = $state<HTMLInputElement>(); // ui-state: the hidden file input's element

	$effect(() => {
		void unwrap(api.GET("/v1/workspaces/{ws}", { params: { path: { ws: projectId } } }))
			.then((p) => (project = p))
			.catch(() => (project = null));
	});

	const note = $derived(
		project?.logoSource === "github" ? `From ${project.logoRef ?? "GitHub"} on GitHub` : project?.logoSource === "file" ? `From ${project.logoRef ?? "a file"}` : project?.logoSource === "upload" ? "Uploaded" : "Its initials, until a logo is set",
	);

	async function openGithub() {
		githubOpen = !githubOpen;
		if (githubOpen) await logo.loadRepos();
	}
</script>

{#if project}
	<div class={["p-setting", !canEdit && "is-disabled"]} data-project-logo>
		<div class="p-setting-text">
			<span class="p-setting-label">Logo</span>
			<div class="p-setting-desc">Next to the project's name in the header and the switcher. A picture in Files works too: “Use as project logo” in its menu</div>
		</div>
		<div class="p-setting-ctl flex flex-wrap items-center gap-[8px]">
			<Avatar name={project.name} seed={project.id} src={project.logo} square size={32} />
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{note}</span>
			{#if canEdit}
				<span bind:this={githubAnchor} class="contents"><Button variant="secondary" size="sm" loading={logo.busy === "github"} onclick={() => void openGithub()}>Choose from GitHub</Button></span>
				<Button variant="secondary" size="sm" loading={logo.busy === "upload"} onclick={() => picker?.click()}>Upload…</Button>
				{#if project.logo}<Button variant="ghost" size="sm" loading={logo.busy === "clear"} onclick={() => void logo.clear()}>Remove</Button>{/if}
				<input
					bind:this={picker}
					type="file"
					accept="image/png,image/jpeg,image/webp,image/gif"
					class="hidden"
					onchange={(event) => {
						const file = event.currentTarget.files?.[0];
						event.currentTarget.value = "";
						if (file) void logo.upload(file);
					}}
				/>
			{/if}
		</div>
	</div>
	{#if logo.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{logo.error}</span>{/if}
	{#if githubOpen && githubAnchor}
		<Menu anchor={githubAnchor} placement="bottom-end" label="Take the logo from a repository's owner" onclose={() => (githubOpen = false)}>
			{#each logo.repos as repo (repo.id)}
				<MenuItem onselect={() => void logo.fromGithub(repo.id)}><span class="font-mono text-(length:--text-sm)/(--lh)">{repo.fullName}</span></MenuItem>
			{:else}
				<MenuItem disabled onselect={() => {}}>No repository in this project yet</MenuItem>
			{/each}
		</Menu>
	{/if}
{/if}
