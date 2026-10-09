<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { ChatLogBlock, type ChatLogLine } from "@yard/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"chatlog">;
	}

	let { canvas, block }: Props = $props();

	// The log outlives its container: the host keeps reporting it after the container is deleted.
	const log = $derived(canvas.host.chatLog?.(block.containerId) ?? null);
	const lines = $derived<ChatLogLine[]>((log?.last ?? []).map((line) => ({ text: `${line.role}: ${line.text}`, tone: line.role === "Agent" ? "muted" : line.role === "Yard" ? "accent" : "user" })));
</script>

<!-- Made taller, it has room to show each line whole. -->
<ChatLogBlock title={log?.deleted ? `${block.title} (deleted)` : block.title} count={log?.messages ?? 0} {lines} wrap={canvas.fixedHeight(block) !== undefined} />
