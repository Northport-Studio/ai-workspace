<script lang="ts">
	import Button from "../Button.svelte";
	import Modal from "../Modal.svelte";
	import DialogFooter from "../controls/DialogFooter.svelte";
	import DialogHeader from "../controls/DialogHeader.svelte";

	interface Props {
		/** The worktree: its repository's name. */
		repo: string;
		/** What is half done, in words: "merge", "rebase", "cherry-pick", "revert". */
		operation: string;
		/** The files that still conflict. */
		files: string[];
		/** The action in flight: its button spins and the others wait. */
		busy?: "resolve" | "abort" | null;
		onresolve: () => void;
		/** Offers "Resolve manually": the conflicts are settled by hand in the editor. */
		onmanual?: () => void;
		onabort: () => void;
		onclose: () => void;
	}

	let { repo, operation, files, busy = null, onresolve, onmanual, onabort, onclose }: Props = $props();

	const SHOWN = 10;
	const title = $derived(`A ${operation} is half done in ${repo}`);
</script>

<Modal width={480} label={title} onclose={() => !busy && onclose()}>
	<DialogHeader {title} />
	<div class="flex flex-col gap-2.5 px-5 pt-1 pb-5" data-git-operation={operation}>
		<p class="m-0 text-(length:--text-md)/(--lh) text-fg">
			It stopped in the middle{files.length ? `, with ${files.length} ${files.length === 1 ? "file" : "files"} still in conflict` : ""}. Nothing can be committed, pulled or updated in this worktree until it is finished or aborted.
		</p>
		{#if files.length > 0}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<ul aria-label="Files in conflict" tabindex="0" class="m-0 flex max-h-[180px] list-none flex-col gap-0.5 overflow-auto rounded-(--r-2) border border-line bg-bg-subtle p-2.5 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">
				{#each files.slice(0, SHOWN) as file (file)}<li class="truncate" title={file}>{file}</li>{/each}
				{#if files.length > SHOWN}<li class="font-sans text-(--text-2)">and {files.length - SHOWN} more</li>{/if}
			</ul>
		{/if}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Aborting puts the worktree back to where it was before the {operation}. What was resolved so far in it is lost.</p>
	</div>
	<DialogFooter>
		<Button variant="secondary" size="md" disabled={!!busy} onclick={() => onclose()}>Cancel</Button>
		<Button variant="danger" size="md" loading={busy === "abort"} disabled={busy === "resolve"} onclick={() => onabort()}>Abort the {operation}</Button>
		{#if onmanual}<Button variant="secondary" size="md" disabled={!!busy} onclick={() => onmanual()}>Resolve manually</Button>{/if}
		<Button variant="primary" size="md" loading={busy === "resolve"} disabled={busy === "abort"} onclick={() => onresolve()}>Resolve with the agent</Button>
	</DialogFooter>
</Modal>
