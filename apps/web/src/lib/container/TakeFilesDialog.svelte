<script lang="ts">
	/*
	 * "Take files into the workspace…": a project without a repository leaves
	 * its results as files in its own directory. This lists them (everything
	 * but the spec, the canvas and Yard's bookkeeping) and copies or moves the
	 * ticked ones into the workspace, where they outlive the project.
	 */
	import { plural } from "@yard/shared";
	import { Banner, Button, Checkbox, DialogBody, DialogFooter, DialogHeader, EmptyState, Icon, Modal, Segmented, Spinner } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { TakeFilesState } from "./take-files.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		project: { id: string; slug: string; title: string };
		/** The project's files, made by the workspace layout for this request. */
		take: TakeFilesState;
		onclose: () => void;
	}

	let { session, project, take, onclose }: Props = $props();

	// svelte-ignore state_referenced_locally
	void take.load();

	/** Taken files can go straight onto the workspace canvas (`session.addFileToCanvas`); a viewer cannot change it. */
	const canPlace = $derived(session.canEdit);
	let adding = $state(false); // ui-state: the request is under way

	const takenFiles = $derived((take.taken ?? []).reduce((sum, item) => sum + item.files, 0));

	/** Copies or moves the ticked files and, unless that was turned off, puts them on the workspace canvas. */
	async function run() {
		const moved = take.move;
		const place = take.toCanvas && canPlace;
		if (!(await take.run())) return;
		const what = `${moved ? "Moved" : "Copied"} ${plural(takenFiles, "file")} to ~/${take.dir}`;
		if (!place) {
			session.toast(what);
			return onclose();
		}
		adding = true;
		const { paths, left } = await take.takenFiles();
		let added = 0;
		let last: string | null = null;
		for (const path of paths) {
			const block = await session.addFileToCanvas({ root: { scope: "workspace" }, path }, { canvas: null, quiet: true });
			if (block) {
				added++;
				last = block.blockId;
			}
		}
		adding = false;
		const blockId = last;
		const rest = left > 0 ? ` (the first ${added}; ${left} more are in Files)` : "";
		if (added > 0 && blockId) session.toast(`${what} and added ${added === 1 ? "it" : "them"} to the workspace canvas${rest}`, "default", { label: "Show", run: () => session.showOnCanvas(blockId) });
		else session.toast(paths.length ? `${what}. They could not be put on the workspace canvas.` : what, paths.length ? "error" : "default");
		onclose();
	}
</script>

<Modal width={520} label="Take files into the workspace" onclose={() => !take.busy && !adding && onclose()}>
	<div class="contents" data-dialog="take-files">
		<DialogHeader title="Take files into the workspace" description={`What "${project.title}" made besides its spec and canvas. Taken files go to ~/${take.dir} in the workspace and stay there when the project is closed.`} />
		<DialogBody>
			{#if take.taken}
				<div class="flex flex-col gap-[8px]" data-take-result>
					<p class="m-0 text-(length:--text-sm)/(--lh) text-fg">{plural(takenFiles, "file")} {take.move ? "moved" : "copied"} to <span class="font-mono text-(length:--text-sm)/(--lh)">~/{take.dir}</span>.</p>
					<ul class="m-0 flex max-h-[220px] list-none flex-col gap-[2px] overflow-auto p-0 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">
						{#each take.taken as item (item.path)}<li class="truncate">~/{item.path}{item.dir ? "/" : ""}</li>{/each}
					</ul>
				</div>
			{:else if take.loading}
				<div class="flex items-center gap-[8px] py-[10px] text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner />Reading the project's files…</div>
			{:else if take.entries.length === 0}
				{#if take.error}<Banner tone="red">{take.error}</Banner>{/if}
				<EmptyState title="Nothing to take">This project has no files besides its spec and its canvas. Notes and images on its canvas can be synced to the workspace canvas from there.</EmptyState>
			{:else}
				<div class="flex items-center justify-between gap-[8px]">
					<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">In <span class="font-mono">~/{project.slug}</span>: {take.entries.length}</span>
					<button type="button" class="min-h-6 border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline decoration-line-strong underline-offset-2 hover:text-fg" onclick={() => take.toggleAll()}>{take.allPicked ? "Select none" : "Select all"}</button>
				</div>
				<ul class="m-0 flex max-h-[260px] list-none flex-col overflow-auto rounded-(--r-3) border border-line p-[4px]" data-take-list>
					{#each take.entries as entry (entry.path)}
						{@const checked = take.picked.has(entry.path)}
						<li>
							<label class="flex cursor-pointer items-center gap-[10px] rounded-(--r-2) px-[8px] py-[7px] hover:bg-(--hover)" data-take-entry={entry.path}>
								<Checkbox {checked} label={entry.path} size={14} disabled={take.busy} onchange={() => take.toggle(entry.path)} />
								<span class="flex-none text-(--text-2)"><Icon name={entry.dir ? "folder" : "file"} size={14} /></span>
								<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) text-fg">{entry.path}{entry.dir ? "/" : ""}</span>
								{#if entry.dir}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{plural(entry.files, "file")}</span>{/if}
							</label>
						</li>
					{/each}
				</ul>
				<div class="flex flex-wrap items-center gap-[10px]">
					<Segmented
						label="Copy or move"
						items={[
							{ value: "copy", label: "Copy" },
							{ value: "move", label: "Move" },
						]}
						value={take.move ? "move" : "copy"}
						onchange={(value) => (take.move = value === "move")}
					/>
					<span class="min-w-[180px] flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)">{take.move ? "The files leave the project and live in the workspace." : "The project keeps its files; the workspace gets a copy."}</span>
				</div>
				{#if canPlace}
					<label class="flex cursor-pointer items-center gap-[10px] text-(length:--text-sm)/(--lh) text-fg" data-take-to-canvas>
						<Checkbox checked={take.toCanvas} label="Add to the workspace canvas" size={14} disabled={take.busy || adding} onchange={() => (take.toCanvas = !take.toCanvas)} />
						<span>Add to the workspace canvas</span>
					</label>
				{/if}
				{#if take.error}<Banner tone="red">{take.error}</Banner>{/if}
			{/if}
		</DialogBody>
		<DialogFooter>
			{#if take.taken}
				<Button variant="ghost" size="sm" disabled={adding} onclick={() => onclose()}>Done</Button>
			{:else}
				<Button variant="ghost" size="sm" disabled={take.busy || adding} onclick={() => onclose()}>{take.entries.length === 0 && !take.loading ? "Close" : "Cancel"}</Button>
				{#if take.loading || take.entries.length > 0}
					<Button variant="primary" size="sm" class="!px-[15px]" loading={take.busy || adding} disabled={take.loading || take.count === 0} onclick={() => void run()}>{take.move ? "Move" : "Copy"} {take.count > 0 ? plural(take.count, "item") : ""}</Button>
				{/if}
			{/if}
		</DialogFooter>
	</div>
</Modal>
