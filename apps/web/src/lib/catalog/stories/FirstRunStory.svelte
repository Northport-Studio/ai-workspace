<script lang="ts">
	import { FirstRun, type FirstRunRow } from "@yard/shared/ui";

	let { done = 2, later = true }: { done?: number; later?: boolean } = $props();
	const rows = $derived<FirstRunRow[]>([
		{ id: "machine", title: "A machine", text: "Where the agents run", icon: "server", done: done > 0 ? "northport-gpu-01" : null, action: "Connect a machine" },
		{ id: "agent", title: "An agent", text: "Your Claude, Codex or Cursor account", icon: "square-terminal", done: done > 1 ? "Claude Code" : null, action: "Sign in an agent" },
		{ id: "repos", title: "Your repositories", text: "Agents only work in the ones you pick", icon: "github", done: done > 2 ? "Connected" : null, action: "Connect GitHub" },
	]);
</script>

<div class="w-full max-w-[640px]"><FirstRun {rows} {later} /></div>
