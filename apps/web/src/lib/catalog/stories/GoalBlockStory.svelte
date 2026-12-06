<script lang="ts">
	import { GoalBlock } from "@yard/shared/ui";

	interface Props {
		canEdit: boolean;
	}

	let { canEdit }: Props = $props();
	const noop = () => {};
</script>

<div class="h-[160px] w-[400px]">
	<GoalBlock title="Build my own Discord" onmore={canEdit ? noop : undefined} />
</div>
