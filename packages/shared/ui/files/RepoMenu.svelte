<script lang="ts">
	/*
	 * What can be done with a row of the repositories on the Files page. A file or folder of a repository is read
	 * here, never changed: open it on GitHub, copy its path, put a file on the canvas. The repository's own row can
	 * also leave the workspace ("Remove from workspace…", asked first by the page).
	 */
	import Icon from "../Icon.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";

	interface Props {
		/** The row's name: the repository's, or the file's or folder's. */
		name: string;
		/** The repository's own row, not one of its files. */
		repo: boolean;
		dir: boolean;
		/** Where the row is on GitHub, at the branch the workspace reads. */
		githubUrl: string;
		/** The row the menu hangs off. */
		anchor: HTMLElement | null;
		oncopy: () => void;
		/** "Add to canvas", for a file, where the person may edit. */
		onadd?: () => void;
		/** "Remove from workspace…", for the repository's row, where the person may edit. */
		onremove?: () => void;
		onclose: () => void;
	}

	let { name, repo, dir, githubUrl, anchor, oncopy, onadd, onremove, onclose }: Props = $props();
</script>

<Menu {anchor} placement="bottom-start" label={`Actions for ${name}`} {onclose}>
	{#if onadd && !dir}
		<MenuItem onselect={onadd}>{#snippet leading()}<Icon name="plus" size={16} class="flex-none text-(--text-2)" />{/snippet}Add to canvas</MenuItem>
	{/if}
	<MenuItem onselect={() => window.open(githubUrl, "_blank", "noopener")}>{#snippet leading()}<Icon name="github" size={16} class="flex-none text-(--text-2)" />{/snippet}Open on GitHub</MenuItem>
	<MenuItem onselect={oncopy}>{#snippet leading()}<Icon name="copy" size={16} class="flex-none text-(--text-2)" />{/snippet}Copy path</MenuItem>
	{#if repo && onremove}
		<MenuDivider />
		<span class="contents" data-menu-remove-repo>
			<MenuItem tone="danger" onselect={onremove}>{#snippet leading()}<Icon name="trash-2" size={16} class="flex-none" />{/snippet}Remove from workspace…</MenuItem>
		</span>
	{/if}
</Menu>
