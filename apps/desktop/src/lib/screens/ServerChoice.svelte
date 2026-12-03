<script lang="ts">
	import { Button, RadioCard, Status, TextField } from "@yard/shared/ui";
	import type { ServerChoice, ServerKind } from "../types.ts";

	interface Props {
		server: ServerChoice | null;
		/** A runner is set up on this computer: it stays with the server it was set up with. */
		runnerSetUp: boolean;
		busy: boolean;
		onuse: (kind: ServerKind, apiUrl?: string) => void;
		/** Inside a settings section, which already names it: no card, no title of its own. */
		plain?: boolean;
	}
	let { server, runnerSetUp, busy, onuse, plain = false }: Props = $props();

	let picked = $state<ServerKind | null>(null);
	let address = $state("");
	const kind = $derived(picked ?? server?.kind ?? "official");
	const changed = $derived(kind !== (server?.kind ?? "official") || (kind === "custom" && address.trim() !== "" && address.trim() !== server?.apiUrl));
	const OPTIONS: { kind: ServerKind; label: string; description: string }[] = [
		{ kind: "official", label: "Yard (useyard.app)", description: "The hosted Yard. Recommended: nothing to run or keep up to date yourself." },
		{ kind: "custom", label: "Another Yard server", description: "A Yard server you or your team run (yard server, or the Docker Compose setup)." },
		{ kind: "local", label: "A Yard server on this computer", description: "Runs Yard's API, web app and database here. Accounts and data stay on this computer; only you can reach it." },
	];

	function use() {
		onuse(kind, kind === "custom" ? address.trim() : undefined);
		picked = null;
	}
</script>

<section class={plain ? "" : "rounded-xl border border-line bg-surface"} data-server>
	{#if !plain}
		<div class="flex items-center gap-3 px-4 py-3">
			<h2 class="m-0 flex-1 text-body font-semibold">Server</h2>
			{#if server}<Status label={server.reachable ? "Answering" : "Not answering"} tone={server.reachable ? "ok" : "danger"} />{/if}
		</div>
	{/if}
	<div class="flex flex-col gap-3 {plain ? '' : 'border-t border-line px-4 py-3'}">
		<p class="m-0 flex flex-wrap items-center gap-2 text-small text-fg-muted">
			<span>Now: <span class="font-mono" data-server-api>{server?.apiUrl ?? "…"}</span></span>
			{#if plain && server}<Status label={server.reachable ? "Answering" : "Not answering"} tone={server.reachable ? "ok" : "danger"} />{/if}
		</p>
		<fieldset class="m-0 flex flex-col gap-2 border-0 p-0">
			<legend class="sr-only">Server</legend>
			{#each OPTIONS as o (o.kind)}
				<RadioCard name="server" value={o.kind} label={o.label} description={o.description} checked={kind === o.kind} disabled={busy} onselect={() => (picked = o.kind)} />
			{/each}
		</fieldset>
		{#if kind === "custom"}
			<TextField label="Address of its API" placeholder="https://api.yard.example.com" type="url" mono value={address || (server?.kind === "custom" ? server.apiUrl : "")} oninput={(v: string) => (address = v)} hint="The API's address, as yard server prints it, not the web app's." />
		{/if}
		{#if changed && runnerSetUp}
			<p class="m-0 text-small text-fg-muted">This computer stays connected to the server it was set up with. To use it with the new one, set it up again after signing in.</p>
		{/if}
		<div class="flex flex-wrap gap-2">
			<Button variant="primary" disabled={!changed || busy || (kind === "custom" && !address.trim())} onclick={use}>{busy ? "Switching" : kind === "local" ? "Start it and use it" : "Use this server"}</Button>
		</div>
	</div>
</section>
