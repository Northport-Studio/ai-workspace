<script lang="ts">
	import { onMount } from "svelte";
	import type { BlockOf } from "@yard/shared/canvas";
	import { SetupBlock } from "@yard/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";
	import { repoBlocksOf } from "../repo-blocks.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"setup">;
	}

	let { canvas, block }: Props = $props();

	const setup = $derived(repoBlocksOf(canvas).setup(block.id));
	onMount(() => void setup.load());
</script>

<!-- The repository placeholder of an older canvas (the toolbar's Repo menu replaced it). A group placeholder of that age never gets here: it is read as an empty group. -->
<SetupBlock
	title="Add a repository"
	options={setup.options}
	loading={setup.loading}
	busy={setup.busy}
	busyText="Adding the repository…"
	error={setup.error}
	disabled={canvas.readOnly}
	emptyText="No repositories available yet."
	newValue={setup.newValue}
	newPlaceholder="new-repo-name"
	newLabel="Create repo"
	onpick={(id) => void setup.pick(id)}
	onnewinput={(value) => (setup.newValue = value)}
	oncreate={() => void setup.create()}
	oncancel={() => setup.cancel()}
/>
