<script lang="ts">
	/*
	 * "Add from Files" (A10): a dialog over the project's folders to pick files already there. Folders open in place,
	 * the crumbs go back up, a file's row picks it (several with a check each), and the button hands them over.
	 * Draws a `FilePickerState` the page or the shell made; stateless.
	 */
	import { formatBytes } from "@yard/shared";
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, Icon, Modal, SearchField, Spinner } from "@yard/shared/ui";
	import type { FilePickerState } from "./file-picker.svelte.ts";
	import { iconOf } from "./row-look.ts";

	interface Props {
		picker: FilePickerState;
	}

	let { picker }: Props = $props();
</script>

{#if picker.open}
	<Modal label={picker.title} width={560} height={540} onclose={() => picker.close()} data-file-picker="">
		<DialogHeader title={picker.title} description="Files already in the project: nothing is uploaded again." />
		<DialogBody>
			<div class="flex min-h-0 flex-1 flex-col gap-2">
				<nav class="flex flex-wrap items-center gap-1 text-(length:--text-sm)/(--lh) text-(--text-2)" aria-label="Folder">
					{#each picker.crumbs as crumb, i (crumb.path)}
						{#if i}<Icon name="chevron-right" size={12} />{/if}
						{#if i === picker.crumbs.length - 1}
							<span class="text-fg" aria-current="page">{crumb.label}</span>
						{:else}
							<button type="button" class="hover:text-fg" onclick={() => void picker.go(crumb.path)}>{crumb.label}</button>
						{/if}
					{/each}
				</nav>
				<SearchField value={picker.filter} onchange={(v) => (picker.filter = v)} placeholder="Filter this folder" />
				{#if picker.error}<Banner tone="red">{picker.error}</Banner>{/if}
				<div class="min-h-0 flex-1 overflow-auto rounded-(--r-2) border border-(--line)" role="listbox" aria-multiselectable={picker.multiple} aria-label="Files">
					{#if picker.loading && !picker.rows.length}
						<div class="flex justify-center p-6"><Spinner size={16} /></div>
					{:else if !picker.shown.length}
						<p class="p-c3 m-0 p-4">{picker.filter ? "Nothing here by that name." : "This folder is empty."}</p>
					{/if}
					{#each picker.shown as row (row.path)}
						{@const folder = row.dir && !row.bundle}
						{@const on = picker.isPicked(row.path)}
						<button
							type="button"
							role="option"
							aria-selected={on}
							class={["flex w-full items-center gap-2 px-3 py-1.5 text-left text-(length:--text-md)/(--lh) hover:bg-(--hover)", { "bg-(--accent-soft)": on }]}
							data-picker-row={row.path}
							onclick={() => picker.press(row)}
							ondblclick={() => !folder && picker.confirm()}
						>
							<Icon name={on ? "circle-check" : iconOf(row)} size={15} class={on ? "text-(--accent-text)" : "text-(--text-2)"} />
							<span class="min-w-0 flex-1 truncate">{row.name}</span>
							{#if folder}<Icon name="chevron-right" size={13} class="text-(--text-2)" />{:else}<span class="p-c3">{formatBytes(row.size, "")}</span>{/if}
						</button>
					{/each}
				</div>
			</div>
		</DialogBody>
		<DialogFooter>
			<span class="p-c3 mr-auto">{picker.count ? `${picker.count} picked` : picker.multiple ? "Pick one file or more" : "Pick a file"}</span>
			<Button variant="ghost" onclick={() => picker.close()}>Cancel</Button>
			<Button variant="primary" disabled={!picker.count} onclick={() => picker.confirm()} data-picker-confirm="">{picker.count > 1 ? `${picker.verb} ${picker.count}` : picker.verb}</Button>
		</DialogFooter>
	</Modal>
{/if}
