<script lang="ts">
	import Button from "../Button.svelte";
	import Modal from "../Modal.svelte";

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
		onabort: () => void;
		onclose: () => void;
	}

	let { repo, operation, files, busy = null, onresolve, onabort, onclose }: Props = $props();

	const SHOWN = 10;
	const title = $derived(`A ${operation} is half done in ${repo}`);
</script>

<Modal width={480} label={title} onclose={() => !busy && onclose()}>
	<div class="flex flex-col gap-[10px] p-[20px]" data-git-operation={operation}>
		<h2 class="m-0 text-[16px] font-semibold">{title}</h2>
		<p class="m-0 text-[13px] leading-[1.55] text-fg-2">
			It stopped in the middle{files.length ? `, with ${files.length} ${files.length === 1 ? "file" : "files"} still in conflict` : ""}. Nothing can be committed, pulled or updated in this worktree until it is finished or aborted.
		</p>
		{#if files.length > 0}
			<ul class="m-0 flex max-h-[180px] list-none flex-col gap-[2px] overflow-auto rounded-[8px] bg-input p-[10px] font-mono text-[11.5px] text-fg-3">
				{#each files.slice(0, SHOWN) as file (file)}<li class="truncate" title={file}>{file}</li>{/each}
				{#if files.length > SHOWN}<li class="text-fg-5">and {files.length - SHOWN} more</li>{/if}
			</ul>
		{/if}
		<p class="m-0 text-[12px] leading-[1.5] text-fg-4">Aborting puts the worktree back to where it was before the {operation}. What was resolved so far in it is lost.</p>
	</div>
	<div class="flex flex-wrap justify-end gap-[8px] border-t border-line px-[20px] py-[12px]">
		<Button variant="ghost" size="sm" disabled={!!busy} onclick={() => onclose()}>Cancel</Button>
		<Button variant="danger-outline" size="sm" loading={busy === "abort"} disabled={busy === "resolve"} onclick={() => onabort()}>Abort the {operation}</Button>
		<Button variant="ink" size="sm" class="!px-[14px]" loading={busy === "resolve"} disabled={busy === "abort"} onclick={() => onresolve()}>Resolve with the agent</Button>
	</div>
</Modal>
