<script lang="ts">
	import { Button, Toggle } from "@yard/shared/ui";
	import ServerChoice from "./ServerChoice.svelte";
	import type { DesktopState, ServerKind } from "../types.ts";

	interface Props {
		desk: DesktopState;
		copied: boolean;
		switching: boolean;
		oncopy: () => void;
		oncheck: () => void;
		onauto: (on: boolean) => void;
		onupdate: () => void;
		onserver: (kind: ServerKind, apiUrl?: string) => void;
	}
	let { desk, copied, switching, oncopy, oncheck, onauto, onupdate, onserver }: Props = $props();
</script>

<section class="flex flex-col gap-5" data-screen="help">
	<h1 class="m-0 text-h2 font-bold">Help &amp; logs</h1>
	<section class="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
		<h2 class="m-0 text-body font-semibold">Something does not work?</h2>
		<p class="m-0 text-small text-fg-muted">Every problem Yard shows has an error code and a guide. To ask for help, copy the details below: Yard's version, this computer's checks and the last log lines, with keys and tokens taken out.</p>
		<div class="flex flex-wrap gap-2">
			<Button onclick={oncopy}>{copied ? "Copied" : "Copy details for support"}</Button>
			<Button variant="ghost" onclick={oncheck}>Check this computer again</Button>
			<Button variant="ghost" href="https://useyard.app/docs/install/desktop" external>Yard for desktop guide</Button>
		</div>
	</section>
	<section class="rounded-xl border border-line bg-surface" data-updates>
		<h2 class="m-0 px-4 py-3 text-body font-semibold">Updates</h2>
		<div class="flex items-start gap-3 border-t border-line px-4 py-3" data-auto-update>
			<div class="min-w-0 flex-1">
				<p class="m-0 text-body font-medium">Automatic updates</p>
				<p class="m-0 text-small text-fg-muted">
					{#if desk.updates.auto}
						Yard {desk.version}. New versions install by themselves when no agent is working; only versions signed by Yard.
					{:else}
						Yard {desk.version}. New versions are not installed until you press Update now. Updates bring security fixes, and Yard may stop working with an old version.
					{/if}
				</p>
			</div>
			<Toggle checked={desk.updates.auto} label="Automatic updates" onchange={onauto} />
		</div>
		{#if !desk.updates.auto}
			<div class="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3" data-update-now>
				<p class="m-0 min-w-0 flex-1 text-small">{desk.updates.available ? `Yard ${desk.updates.available} is available.` : "No newer version found yet; Yard checks every 6 hours."}</p>
				<Button variant={desk.updates.available ? "primary" : "ghost"} onclick={onupdate}>Update now</Button>
			</div>
		{/if}
		{#each [...desk.updates.entries].reverse() as u, i (i)}
			<p class="m-0 border-t border-line px-4 py-2.5 text-small">{new Date(u.at).toLocaleDateString()} · {u.from} → {u.to}: {u.outcome === "installed" ? "installed" : u.outcome === "rolled_back" ? `put back to ${u.from} (${u.reason ?? "did not start"})` : u.outcome}</p>
		{/each}
	</section>
	<ServerChoice server={desk.server} runnerSetUp={desk.setUp} busy={switching} onuse={onserver} />
	<p class="m-0 text-small text-fg-muted">Data in {desk.dataDir}</p>
</section>
