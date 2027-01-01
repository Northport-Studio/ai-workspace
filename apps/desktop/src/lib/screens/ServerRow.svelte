<script lang="ts">
	/**
	 * The server in one line ("Yard server: useyard.app · Yard online · Change"), on Welcome, at the foot of Overview and in
	 * Settings. Change opens the three choices under it (ServerChoice).
	 */
	import { Icon, Status } from "@yard/shared/ui";
	import { serverName } from "../desktop.svelte.ts";
	import ServerChoice from "./ServerChoice.svelte";
	import type { ServerChoice as Server, ServerKind } from "@yard/shared/desktop";

	interface Props {
		server: Server | null;
		runnerSetUp: boolean;
		busy: boolean;
		onuse: (kind: ServerKind, apiUrl?: string) => void;
		/** `center` on Welcome; `start` in a page. */
		align?: "center" | "start";
		/** Said after the server on the same line (Overview: how updates install). */
		note?: string;
	}
	let { server, runnerSetUp, busy, onuse, align = "start", note }: Props = $props();
	let open = $state(false);
	const KIND: Record<ServerKind, string> = { official: "Yard online", custom: "your own server", local: "everything here" };
	// A server that does not answer opens the choices by itself: there is nothing else to do with it.
	const shown = $derived(open || (!!server && !server.reachable));
</script>

<div class="flex w-full flex-col gap-4" data-server-row>
	<p class="m-0 flex flex-wrap items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2) {align === 'center' ? 'justify-center' : ''}">
		<span>Yard server</span>
		<span class="inline-flex h-6 items-center gap-1.5 rounded-(--r-2) border border-line bg-(--panel) px-2 text-fg" data-server-api={server?.apiUrl ?? ""}>
			<Icon name="globe" size={14} class="text-(--text-2)" />{serverName(server)} · {KIND[server?.kind ?? "official"]}
		</span>
		{#if server && !server.reachable}<Status label="Not answering" tone="danger" />{/if}
		<button type="button" class="font-semibold text-accent-text hover:underline" aria-expanded={shown} onclick={() => (open = !shown)} data-server-change>{shown ? "Close" : "Change"}</button>
		{#if note}<span>· {note}</span>{/if}
	</p>
	{#if shown}
		<ServerChoice {server} {runnerSetUp} {busy} onuse={(kind: ServerKind, apiUrl?: string) => ((open = false), onuse(kind, apiUrl))} />
	{/if}
</div>
