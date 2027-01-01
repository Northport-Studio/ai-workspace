<script lang="ts">
	import { LinkedPanel, type LinkedRow } from "@yard/shared/ui";

	let { canEdit = true, dropping = false, empty = false, following = true }: { canEdit?: boolean; dropping?: boolean; empty?: boolean; following?: boolean } = $props();
	// svelte-ignore state_referenced_locally
	let subscribed = $state(following);
	$effect(() => {
		subscribed = following;
	});

	const outgoing: LinkedRow[] = [
		{ id: "l1", key: "task:tsk_1", title: "Ship the checkout page", label: "Task", icon: "circle-check", quote: "before [[task]] is done" },
		{ id: "l2", key: "date:2026-12-10", title: "Dec 10", label: "Date", icon: "clock" },
	];
	const incoming: LinkedRow[] = [{ id: "l3", key: "cycle:cyc_1", title: "Cycle 14", label: "Cycle", icon: "refresh-cw" }];
	let attached = $state<LinkedRow[]>([{ id: "l4", key: "file:uploads/brief.pdf", title: "brief.pdf", label: "File", icon: "file", by: "Alex Kim", detachable: true }]);
</script>

<div class="w-80">
	<LinkedPanel outgoing={empty ? [] : outgoing} incoming={empty ? [] : incoming} attached={empty ? [] : attached} {canEdit} {dropping} {subscribed} subscribedWhy={subscribed ? "You were mentioned in it" : undefined} onsubscribe={(on) => (subscribed = on)} onattach={() => {}} ondetach={(row) => (attached = attached.filter((r) => r.id !== row.id))} />
</div>
