<script lang="ts" module>
	export interface ImplementRepo {
		id: string;
		name: string;
		ticked: boolean;
		/** What it is for: "The library page". */
		note?: string;
	}
</script>

<script lang="ts">
	/* Implement: the same project goes on with its screens and comments, and gets a worktree in each repository ticked. */
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import DialogFooter from "../controls/DialogFooter.svelte";
	import DialogHeader from "../controls/DialogHeader.svelte";
	import DialogBody from "../controls/DialogBody.svelte";
	import Modal from "../Modal.svelte";

	interface Props {
		repos: ImplementRepo[];
		/** "bulk-select from main". */
		branch?: string;
		busy?: boolean;
		onrepo: (id: string, ticked: boolean) => void;
		onstart: () => void;
		onclose: () => void;
	}

	let { repos, branch, busy = false, onrepo, onstart, onclose }: Props = $props();
	const any = $derived(repos.some((repo) => repo.ticked));
</script>

<Modal width={560} label="Implement these screens" sheet {onclose} data-implement-dialog="">
	<DialogHeader title="Implement these screens" description="The same project goes on: the agent keeps the screens and your comments, and gets a worktree in each repository." />
	<DialogBody>
		{#if repos.length}
			<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-(--r-3) border border-line p-0">
				{#each repos as repo (repo.id)}
					<li class="flex min-h-10 min-w-0 items-center gap-2 px-3 py-1" data-implement-repo={repo.name}>
						<Checkbox checked={repo.ticked} size={18} label="Work in {repo.name}" onchange={(on) => onrepo(repo.id, on)} />
						<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh)">{repo.name}</span>
						{#if repo.note}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{repo.note}</span>{/if}
					</li>
				{/each}
			</ul>
		{:else}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No repositories on this workspace yet: it builds in the project's own files.</p>
		{/if}
	</DialogBody>
	<DialogFooter>
		{#if branch && any}<span class="mr-auto min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">Branch <span class="font-mono">{branch}</span></span>{/if}
		<Button variant="secondary" disabled={busy} onclick={onclose}>Cancel</Button>
		<span data-implement-start><Button variant="primary" loading={busy} onclick={onstart}>Start</Button></span>
	</DialogFooter>
</Modal>
