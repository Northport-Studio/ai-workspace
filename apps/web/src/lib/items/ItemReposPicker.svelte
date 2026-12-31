<script lang="ts">
	/*
	 * The item head's repositories: which of the project's repositories its box checks out when work starts, picked
	 * from a menu, or a new one made on GitHub ("New repository…"). Once the box is made it only says which it has.
	 */
	import { untrack } from "svelte";
	import { Badge, Button, DialogBody, DialogFooter, DialogHeader, Menu, MenuDivider, MenuItem, Modal, TextField } from "@yard/shared/ui";
	import type { ItemRepos } from "./item-repos.svelte.ts";

	interface Props {
		repos: ItemRepos;
		/** The org (its id), for a new repository. */
		org: string;
		/** Drawn with its menu open (the catalog's picking state). */
		open?: boolean;
	}

	let { repos, org, open: startOpen = false }: Props = $props();

	let anchor = $state<HTMLElement | null>(null); // ui-state: the button the picker hangs from, while open
	let wrap = $state<HTMLElement | null>(null); // ui-state: the button's box, for opening it from `open`
	$effect(() => {
		if (startOpen && wrap) untrack(() => (anchor = wrap?.querySelector<HTMLElement>("[data-item-repos]") ?? null));
	});
	let creating = $state(false); // ui-state: the New repository field is showing
	let name = $state(""); // ui-state: the new repository's name, until it is made

	const valid = $derived(/^[A-Za-z0-9._-]{1,100}$/.test(name.trim()));

	function open(event: MouseEvent) {
		anchor = anchor ? null : (event.currentTarget as HTMLElement);
	}

	// The project's repositories, again whenever the item shown is in another project.
	const project = $derived(repos.item()?.projectId ?? null);
	$effect(() => {
		if (project) untrack(() => void repos.load());
	});

	async function create() {
		if (!valid) return;
		if (await repos.create(org, name)) {
			creating = false;
			name = "";
		}
	}
</script>

{#if repos.fixed}
	{#if repos.picked.length}<Badge tone="neutral" icon="folder-git-2" data-item-repos>{repos.label}</Badge>{/if}
{:else}
	<span class="wrap" bind:this={wrap}><Button size="md" variant="ghost" icon="folder-git-2" loading={repos.busy === "save"} haspopup="menu" expanded={!!anchor} onclick={open} data-item-repos>{repos.label}</Button></span>
	<!-- Only while open: on a phone the menu is a bottom sheet, which is drawn whenever it is in the page. -->
	{#if anchor}<Menu {anchor} label="Repositories" placement="bottom-end" onclose={() => (anchor = null)}>
		{#if !repos.loaded}
			<MenuItem disabled onselect={() => {}}>Loading…</MenuItem>
		{:else if repos.choices.length === 0}
			<MenuItem disabled onselect={() => {}}>The project has no repository yet</MenuItem>
		{/if}
		{#each repos.choices as repo (repo.id)}
			<MenuItem checked={repos.picked.includes(repo.id)} toggle onselect={() => void repos.toggle(repo.id)}>{repo.fullName}</MenuItem>
		{/each}
		<MenuDivider />
		<MenuItem icon="plus" onselect={() => { anchor = null; creating = true; }}>New repository…</MenuItem>
	</Menu>{/if}
{/if}

{#if creating}
	<Modal width={460} label="New repository" onclose={() => (creating = false)}>
		<DialogHeader title="New repository" description="Made on GitHub (private), added to this project, and checked out in this item's box when work starts." />
		<DialogBody>
			<TextField label="Name" value={name} mono autofocus placeholder="thumbnail-worker" error={name && !valid ? "Letters, digits, dots, dashes and underscores" : repos.error} oninput={(v) => (name = v)} onkeydown={(e) => e.key === "Enter" && void create()} name="repo-name" />
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" size="sm" onclick={() => (creating = false)}>Cancel</Button>
			<Button variant="primary" size="sm" disabled={!valid} loading={repos.busy === "create"} onclick={() => void create()} data-item-repo-create>Make it</Button>
		</DialogFooter>
	</Modal>
{/if}

<style>
	.wrap {
		display: inline-flex;
	}
</style>
