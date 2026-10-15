<script lang="ts">
	import { Tag } from "@yard/shared/ui";
	let { text = "Repository" }: { text?: string } = $props();
</script>

<Tag>{text}</Tag>
