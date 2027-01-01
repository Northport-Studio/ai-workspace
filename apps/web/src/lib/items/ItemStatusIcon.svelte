<script lang="ts">
	/* An item's status as its mark: the icon in the status's colour, named for screen readers. */
	import type { ItemStatus } from "@yard/shared/contract";
	import { Icon } from "@yard/shared/ui";
	import { STATUS_MARKS } from "./format.ts";

	interface Props {
		status: ItemStatus;
		size?: number;
	}

	let { status, size = 16 }: Props = $props();
	const mark = $derived(STATUS_MARKS[status]);
</script>

<span class={["status", mark.tone]} title={mark.label} data-item-status={status}><Icon name={mark.icon} {size} label={mark.label} /></span>

<style>
	.status {
		display: inline-flex;
		flex: none;
		align-items: center;
		color: var(--text-3);
	}
	.accent {
		color: var(--accent);
	}
	.success {
		color: var(--success);
	}
	.warning {
		color: var(--warning);
	}
	.info {
		color: var(--info);
	}
	.danger {
		color: var(--danger);
	}
</style>
