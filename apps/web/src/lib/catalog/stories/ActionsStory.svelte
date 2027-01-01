<script lang="ts">
	/* ActionBadge with demo data: the args its story's controls change. */
	import { ActionBadge, type ActionBadgeKind } from "@yard/shared/ui";

	let { badge = "script", label = "" }: { kind?: string; badge?: string; label?: string } = $props();
</script>

<div class="flex w-full max-w-[1000px] flex-col gap-3">
	<div class="flex flex-wrap gap-2">
		<ActionBadge kind={badge as ActionBadgeKind} label={label || undefined} />
		{#each ["script", "agent", "approval", "action", "wait", "if", "notify"] as other (other)}<ActionBadge kind={other as ActionBadgeKind} />{/each}
	</div>
</div>
