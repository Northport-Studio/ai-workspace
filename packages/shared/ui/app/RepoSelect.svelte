<script lang="ts" module>
	/** A repository as a doc's selector lists it. */
	export interface RepoChoice {
		id: string;
		/** `Northport-Studio/ai-workspace`. */
		name: string;
		/** The branch the workspace reads: `main`. */
		branch?: string;
		on: boolean;
		/** Why it is listed with the doc: "mentioned in it", "dragged on from Files". Left out: a workspace repository the doc does not reference. */
		reason?: string;
	}
</script>

<script lang="ts">
	/*
	 * A doc's repositories, in its header: the initials of the ones on and how many, opening a list of the ones the doc
	 * references (on unless turned off, with why) and the workspace's others (off unless turned on). What is on is the
	 * repository context work started from the doc begins with.
	 */
	import Checkbox from "../Checkbox.svelte";
	import Icon from "../Icon.svelte";
	import Popover from "../controls/Popover.svelte";

	interface Props {
		repos: RepoChoice[];
		ontoggle: (id: string, on: boolean) => void;
		/** "Connect another repository…": the workspace's repository settings. */
		onconnect?: () => void;
		disabled?: boolean;
		/** Opened in place, for the catalog. */
		open?: boolean;
	}

	let { repos, ontoggle, onconnect, disabled = false, open = false }: Props = $props();
	let anchor = $state<HTMLElement | null>(null);
	let button = $state<HTMLButtonElement>();
	$effect(() => {
		if (open && button) anchor = button;
	});

	const on = $derived(repos.filter((repo) => repo.on));
	const referenced = $derived(repos.filter((repo) => repo.reason));
	const others = $derived(repos.filter((repo) => !repo.reason));
	/** Two letters of a repository's short name: `ai`, `ey`. */
	const initials = (name: string) => (name.split("/").pop() ?? name).replace(/[^a-z0-9]/gi, "").slice(0, 2).toLowerCase();
</script>

{#snippet row(repo: RepoChoice)}
	<label class="flex cursor-pointer items-start gap-2.5 rounded-control px-2 py-1.5 hover:bg-surface-hover" data-repo-choice={repo.id} data-on={repo.on ? "" : undefined}>
		<span class="pt-0.5"><Checkbox checked={repo.on} label={repo.name} {disabled} onchange={(value) => ontoggle(repo.id, value)} /></span>
		<Icon name="branch" size={14} class="mt-1 flex-none text-fg-muted" />
		<span class="flex min-w-0 flex-1 flex-col">
			<span class="truncate text-small text-fg">{repo.name}</span>
			<span class="truncate text-small text-fg-muted">{[repo.branch, repo.reason].filter(Boolean).join(" · ")}</span>
		</span>
	</label>
{/snippet}

<button
	bind:this={button}
	type="button"
	class="inline-flex h-9 flex-none items-center gap-2 rounded-control border border-line-strong bg-surface px-2.5 text-small text-fg hover:bg-surface-hover"
	aria-haspopup="dialog"
	aria-expanded={!!anchor}
	title="The repositories work from this doc starts with"
	data-repo-select={on.length}
	onclick={(event) => (anchor = anchor ? null : event.currentTarget)}
>
	<Icon name="branch" size={14} class="flex-none text-fg-muted" />
	{#if on.length}
		<span class="flex flex-none items-center gap-0.5" aria-hidden="true">
			{#each on.slice(0, 3) as repo (repo.id)}<span class="rounded-control bg-surface-active px-1 font-mono text-small leading-4 text-fg-muted">{initials(repo.name)}</span>{/each}
		</span>
	{/if}
	<span>{on.length === 1 ? "1 repo" : `${on.length} repos`}</span>
	<Icon name="chevron-down" size={12} class="flex-none text-fg-muted" />
</button>

{#if anchor}
	<Popover {anchor} placement="bottom-end" width={320} padding={8} maxHeight={440} label="Repositories of this doc" onclose={() => (anchor = null)}>
		<div class="flex flex-col gap-1" data-repo-select-list>
			<h3 class="m-0 px-2 pt-1 text-small font-semibold text-fg-muted">Referenced in this doc</h3>
			{#each referenced as repo (repo.id)}{@render row(repo)}{:else}<p class="m-0 px-2 py-1 text-small text-fg-muted">None yet. Mention one, or drag one on from Files.</p>{/each}
			{#if others.length}
				<h3 class="m-0 px-2 pt-2 text-small font-semibold text-fg-muted">Workspace repositories</h3>
				{#each others as repo (repo.id)}{@render row(repo)}{/each}
			{/if}
			{#if onconnect}
				<div class="mt-1 border-t border-line pt-1">
					<button type="button" class="flex w-full items-center gap-2 rounded-control border-none bg-transparent px-2 py-1.5 text-left text-small text-fg hover:bg-surface-hover" data-repo-connect onclick={() => ((anchor = null), onconnect())}><Icon name="plus" size={14} class="text-fg-muted" />Connect another repository…</button>
				</div>
			{/if}
			<p class="m-0 px-2 pb-1 pt-1 text-small text-fg-muted">Referenced repos become the default context when you work from this doc.</p>
		</div>
	</Popover>
{/if}
