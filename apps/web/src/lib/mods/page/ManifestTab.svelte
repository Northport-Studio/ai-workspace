<script lang="ts">
	/* mod.json and the mod's other files, as the prototype's `mod-config`: the files on the left, the one picked on the right. */
	import Pane from "./Pane.svelte";
	import FileView from "./FileView.svelte";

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

<div class="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
	<div class="flex min-w-0 flex-col gap-4">
		<Pane title="Files" note={folder}>
			<ul class="m-0 flex list-none flex-col gap-0.5 p-0 font-mono text-(length:--text-sm)/(--lh)">
				{#each files as path (path)}
					<li><button type="button" aria-current={file === path} class={["w-full truncate rounded-(--r-2) px-2 py-1 text-left", file === path ? "bg-accent-subtle text-fg" : "text-(--text-2) hover:bg-(--hover)"]} onclick={() => onfile(path)}>{path}</button></li>
				{/each}
			</ul>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Not in the files: keys and passwords. A file names them, like <code>secrets.API_KEY</code>, and Yard fills them in when a run starts.</p>
		</Pane>
	</div>
	<div class="min-w-0">
		{#if file}<Pane title={file} note="read only · change it with Edit"><FileView {text} label={file} /></Pane>{/if}
	</div>
</div>
