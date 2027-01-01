<script lang="ts">
	import { RunCard, type RunStatus } from "@yard/shared/ui";

	interface Props {
		agent: string;
		title: string;
		status: RunStatus;
		sub: string;
		steps: boolean;
	}

	let { agent, title, status, sub, steps }: Props = $props();
	const list = $derived(
		steps
			? [
					{ label: "Read the issue and the failing test", status: "done" as const, time: "12s" },
					{ label: "Change the parser", status: status === "failed" ? ("failed" as const) : status === "done" ? ("done" as const) : ("running" as const), time: "1m" },
					{ label: "Run the tests", status: status === "done" ? ("done" as const) : ("pending" as const) },
				]
			: [],
	);
</script>

<div class="w-80">
	<RunCard {agent} {title} {status} sub={sub || undefined} steps={list} onoptions={() => {}} />
</div>
