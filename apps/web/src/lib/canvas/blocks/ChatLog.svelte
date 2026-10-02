<script lang="ts">
	import type { BlockOf } from "@horus/shared/canvas";
	import { ChatLogBlock, type ChatLogLine } from "@horus/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"chatlog">;
	}

	let { canvas, block }: Props = $props();

	// The log outlives its container: the host keeps reporting it after the container is deleted.
	const log = $derived(canvas.host.chatLog?.(block.containerId) ?? null);
	const lines = $derived<ChatLogLine[]>((log?.last ?? []).map((line) => ({ text: `${line.role}: ${line.text}`, tone: line.role === "Agent" ? "muted" : line.role === "Horus" ? "accent" : "user" })));
</script>

<ChatLogBlock title={log?.deleted ? `${block.title} · deleted` : block.title} count={log?.messages ?? 0} {lines} />
