<script lang="ts">
	import { Banner } from "@yard/shared/ui";
	let { tone = "info", text = "This branch is read-only." }: { tone?: "info" | "amber" | "red"; text?: string } = $props();
</script>

<Banner {tone}>{text}</Banner>
