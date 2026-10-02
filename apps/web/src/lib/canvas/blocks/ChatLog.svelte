<script lang="ts">
	import type { BlockOf } from "@horus/shared/canvas";
	import { ChatLogBlock } from "@horus/shared/ui";

	interface Props {
		block: BlockOf<"chatlog">;
	}

	let { block }: Props = $props();
</script>

<ChatLogBlock title={block.title} count={0} lines={[]} />
