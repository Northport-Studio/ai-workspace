<script lang="ts">
	import { untrack } from "svelte";
	import { TerminalFrame } from "@horus/shared/ui";
	import { TerminalSession } from "./session.svelte.ts";

	interface Props {
		workspaceId: string;
		/** Container slug, or null for the workspace's own terminal. */
		container: string | null;
		/** The terminal is the visible tab: it is fitted and focused. */
		active: boolean;
	}

	let { workspaceId, container, active }: Props = $props();

	let host = $state<HTMLDivElement>();
	let session = $state.raw<TerminalSession | null>(null);

	// Props are re-read whenever anything behind them changes; these only change when the value does.
	const workspace = $derived(workspaceId);
	const slug = $derived(container);

	$effect(() => {
		const el = host;
		if (!el) return;
		const created = new TerminalSession(workspace, slug);
		session = created;
		untrack(() => void created.mount(el));
		return () => {
			created.dispose();
			session = null;
		};
	});

	// Fit and focus once the shell is attached, and again whenever the tab is shown.
	$effect(() => {
		if (active && session && session.message === null) session.activate();
	});
</script>

<TerminalFrame message={session ? (session.message ?? undefined) : "Starting shell…"} onreconnect={session?.canReconnect ? () => session?.reconnect() : undefined}>
	<div bind:this={host} class="min-h-0 w-full flex-1 overflow-hidden" data-terminal={container ?? "workspace"}></div>
</TerminalFrame>
