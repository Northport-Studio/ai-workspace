<script lang="ts">
	import { onMount } from "svelte";
	import type { BlockOf } from "@horus/shared/canvas";
	import { SetupBlock } from "@horus/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";
	import { SetupState } from "../setup.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"setup">;
	}

	let { canvas, block }: Props = $props();

	// svelte-ignore state_referenced_locally
	const setup = new SetupState(canvas, block.id, block.kind);
	onMount(() => void setup.load());
</script>

<SetupBlock
	kind={block.kind}
	title={block.kind === "repo" ? "Add a repository" : "Add a context"}
	options={setup.options}
	loading={setup.loading || setup.busy}
	emptyText={block.kind === "repo" ? "No repositories available yet." : "No contexts in other workspaces yet."}
	newValue={setup.newValue}
	newPlaceholder={block.kind === "repo" ? "new-repo-name" : "New context name"}
	newLabel={block.kind === "repo" ? "Create repo" : "Create"}
	onpick={(id) => void setup.pick(id)}
	onnewinput={(value) => (setup.newValue = value)}
	oncreate={() => void setup.create()}
	oncancel={() => setup.cancel()}
/>
