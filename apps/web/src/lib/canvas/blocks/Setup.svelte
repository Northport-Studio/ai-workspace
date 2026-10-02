<script lang="ts">
	import { onMount } from "svelte";
	import type { BlockOf } from "@yard/shared/canvas";
	import { SetupBlock } from "@yard/shared/ui";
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

<!-- `kind` is the block type the placeholder turns into; the product calls a `context` a group. -->
<SetupBlock
	kind={block.kind}
	title={block.kind === "repo" ? "Add a repository" : "Add a group"}
	options={setup.options}
	loading={setup.loading}
	busy={setup.busy}
	busyText={block.kind === "repo" ? "Adding the repository…" : undefined}
	error={setup.error}
	disabled={canvas.readOnly}
	emptyText={block.kind === "repo" ? "No repositories available yet." : "No groups in other workspaces yet."}
	newValue={setup.newValue}
	newPlaceholder={block.kind === "repo" ? "new-repo-name" : "New group name"}
	newLabel={block.kind === "repo" ? "Create repo" : "Create"}
	onpick={(id) => void setup.pick(id)}
	onnewinput={(value) => (setup.newValue = value)}
	oncreate={() => void setup.create()}
	oncancel={() => setup.cancel()}
/>
