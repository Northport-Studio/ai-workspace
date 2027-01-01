<script lang="ts">
	/*
	 * mod.json and the mod's other files, as the prototype's `mod-config`: the files on the left as Pane rows, the one
	 * picked on the right, read only.
	 */
	import { Icon } from "@yard/shared/ui";
	import Pane from "./Pane.svelte";
	import FileView from "./FileView.svelte";
	import "./mod-page.css";

	interface Props {
		files: string[];
		file: string | null;
		text: string;
		/** Where the folder lives: `.yard/mods/jira/`. */
		folder: string;
		onfile: (path: string) => void;
	}
	let { files, file, text, folder, onfile }: Props = $props();
</script>

<div class="mod-cols files">
	<div class="mod-col">
		<Pane title="Files" note={folder}>
			<ul class="p-list file-list" aria-label="Files">
				{#each files as path (path)}
					<li><button type="button" aria-current={file === path} class={["p-row file-row", file === path && "is-selected"]} onclick={() => onfile(path)}><Icon name="file" size="sm" class="p-i" /><span class="p-row-title p-mono">{path}</span></button></li>
				{/each}
			</ul>
			<p class="mod-p dim">Not in the files: keys and passwords. A file names them, like <code>secrets.API_KEY</code>, and Yard fills them in when a run starts.</p>
		</Pane>
	</div>
	<div class="mod-col">
		{#if file}<Pane title={file} note="read only · change it with Edit"><FileView {text} label={file} /></Pane>{/if}
	</div>
</div>

<style>
	.file-list {
		margin: 0 calc(-1 * var(--s3));
		padding: 0;
		list-style: none;
	}
	.file-row {
		width: 100%;
		text-align: left;
		font-size: var(--text-sm);
	}
</style>
