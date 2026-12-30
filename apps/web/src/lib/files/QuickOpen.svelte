<script lang="ts">
	/*
	 * ⌘O in Files (A13): Pane's go-to-file palette over the project's files and its repositories', the matched letters
	 * bold. Picking a file opens it (the page decides where: the inspector, or the editor with Mod+Enter).
	 */
	import { FileFinder } from "@yard/shared/ui";
	import type { FileFind, FindPlace } from "./find.svelte.ts";

	interface Props {
		find: FileFind;
		inline?: boolean;
		onopen: (place: FindPlace, path: string, opts: { split: boolean }) => void;
	}

	let { find, inline = false, onopen }: Props = $props();
</script>

<FileFinder
	variant="palette"
	open={find.open}
	{inline}
	query={find.query}
	groups={find.groups}
	loading={find.loading}
	placeholder="Go to a file by name"
	onquery={(q) => (find.query = q)}
	onpick={(id, opts) => {
		const hit = find.parse(id);
		find.close();
		if (hit) onopen(hit.place, hit.path, opts);
	}}
	onclose={() => find.close()}
/>
