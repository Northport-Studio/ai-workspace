<script lang="ts">
	import { Button } from "@yard/shared/ui";
	import type { DesktopState } from "../types.ts";

	interface Props {
		desk: DesktopState;
		copied: boolean;
		oncopy: () => void;
		oncheck: () => void;
	}
	let { desk, copied, oncopy, oncheck }: Props = $props();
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
		<p class="m-0 border-t border-line px-4 py-3 text-small text-fg-muted">Yard {desk.version}. Yard updates itself when no agent is working; there is nothing to do.</p>
		{#each [...desk.updates.entries].reverse() as u, i (i)}
			<p class="m-0 border-t border-line px-4 py-2.5 text-small">{new Date(u.at).toLocaleDateString()} · {u.from} → {u.to}: {u.outcome === "installed" ? "installed" : u.outcome === "rolled_back" ? `put back to ${u.from} (${u.reason ?? "did not start"})` : u.outcome}</p>
		{/each}
	</section>
	<p class="m-0 text-small text-fg-muted">Data in {desk.dataDir}</p>
</section>
