<script lang="ts">
	import { onMount } from "svelte";
	import { BucketsState } from "#lib/state/buckets.svelte.ts";
	import BucketsPanel from "#lib/settings/BucketsPanel.svelte";

	const buckets = new BucketsState(() => ({ kind: "instance" }));
	onMount(() => void buckets.load());
</script>

<BucketsPanel {buckets} kind="instance" />
