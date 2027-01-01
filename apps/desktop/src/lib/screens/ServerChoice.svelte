<script lang="ts">
	/**
	 * The three ways this computer can use Yard, each a card: everything on this computer (`yard server`, started by the
	 * app), Yard online at useyard.app (the default), or your own server on another machine (its address typed in the
	 * card). "Use this server" appears once the choice differs from the one in use. Opened from the server row (ServerRow).
	 */
	import { Button, Tag, TextField } from "@yard/shared/ui";
	import { SERVER_MODES as OPTIONS, type ServerChoice, type ServerKind } from "@yard/shared/desktop";

	interface Props {
		server: ServerChoice | null;
		/** A runner is set up on this computer: it stays with the server it was set up with. */
		runnerSetUp: boolean;
		busy: boolean;
		onuse: (kind: ServerKind, apiUrl?: string) => void;
	}
	let { server, runnerSetUp, busy, onuse }: Props = $props();

	let picked = $state<ServerKind | null>(null);
	let address = $state("");
	const kind = $derived(picked ?? server?.kind ?? "official");
	const typed = $derived(address.trim());
	const changed = $derived(kind !== (server?.kind ?? "official") || (kind === "custom" && typed !== "" && typed !== server?.apiUrl));

	function use() {
		onuse(kind, kind === "custom" ? typed : undefined);
		picked = null;
	}
</script>

<fieldset class="m-0 flex flex-col gap-2 border-0 p-0" data-server>
	<legend class="sr-only">Yard server</legend>
	{#each OPTIONS as o (o.kind)}
		{@const checked = kind === o.kind}
		<div class="flex flex-col gap-3 rounded-(--r-3) border px-4 py-3 {checked ? 'border-accent-text bg-accent-subtle' : 'border-line bg-(--panel)'} {busy ? 'opacity-50' : ''}" data-server-option={o.kind}>
			<label class="flex items-start gap-3 {busy ? '' : 'cursor-pointer'}">
				<input type="radio" name="server" value={o.kind} {checked} disabled={busy} onchange={() => (picked = o.kind)} class="mt-1 size-4 flex-none accent-[var(--accent-text)]" />
				<span class="flex min-w-0 flex-1 flex-col">
					<span class="font-semibold text-fg">{o.label}</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{o.description}</span>
				</span>
				{#if o.kind === "official"}<Tag>Default</Tag>{/if}
			</label>
			{#if o.kind === "custom" && checked}
				<div class="pl-7">
					<TextField label="Server address" placeholder="https://api.yard.example.com" type="url" mono value={address || (server?.kind === "custom" ? server.apiUrl : "")} oninput={(v: string) => (address = v)} hint="The address of its API, as yard server prints it. Yard checks that it answers before switching." />
				</div>
			{/if}
		</div>
	{/each}
	{#if changed && runnerSetUp}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">This computer stays with the server it was set up with. To run workspaces for the new one, connect again after switching.</p>
	{/if}
	{#if changed}
		<div class="flex flex-wrap gap-2 pt-1">
			<Button variant="primary" disabled={busy || (kind === "custom" && !typed)} loading={busy} onclick={use}>{busy ? "Switching" : kind === "local" ? "Start it and use it" : "Use this server"}</Button>
		</div>
	{/if}
</fieldset>
