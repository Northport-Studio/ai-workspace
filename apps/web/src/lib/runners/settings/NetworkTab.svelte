<script lang="ts">
	/* The runner's own address: terminals and downloads go straight to it from browsers that can reach it. */
	import { Button, SettingsSection, Status, TextField } from "@yard/shared/ui";
	import type { Runner } from "#lib/state/runners.svelte.ts";

	interface Props {
		runner: Runner;
		/** The address as typed. */
		url: string;
		busy?: boolean;
		oninput: (text: string) => void;
		/** A new address, "verify" to check the saved one again, null to remove it. */
		onsave: (value: string | null | "verify") => void;
	}

	let { runner, url, busy = false, oninput, onsave }: Props = $props();

	const STATUS = { ok: "Answers as this computer", unverified: "Not checked yet", unreachable: "Does not answer as this computer" } as const;
	const TONE = { ok: "ok", unverified: "neutral", unreachable: "danger" } as const;
</script>

<SettingsSection title="Own address" description="Optional. An https address this computer answers on, so terminals and downloads go straight to it instead of through the API.">
	<div class="flex flex-col gap-[8px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3">
		<div class="flex flex-wrap items-center gap-[6px]" data-runner-direct>
			<TextField size="sm" mono class="min-w-[220px] flex-1" label="Address" placeholder="https://runner-1.example.com" value={url} {oninput} />
			<Button variant="secondary" size="sm" loading={busy} disabled={!url.trim() || url.trim() === runner.direct?.url} onclick={() => onsave(url.trim())}>Save</Button>
			{#if runner.direct}
				<Button variant="ghost" size="sm" disabled={busy} onclick={() => onsave("verify")}>Check</Button>
				<Button variant="ghost" size="sm" disabled={busy} onclick={() => onsave(null)}>Remove</Button>
			{/if}
		</div>
		{#if runner.direct}
			<div class="flex min-w-0 flex-wrap items-center gap-[6px] text-(length:--text-sm)/(--lh) text-(--text-2)" data-runner-direct-status={runner.direct.status}>
				<Status variant="plain" tone={TONE[runner.direct.status]} label={STATUS[runner.direct.status]} />
				<span class="min-w-0 break-all">{runner.direct.url}{runner.direct.error ? ` (${runner.direct.error})` : ""}</span>
			</div>
		{/if}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Set it on the machine with <span class="font-mono">yard runner direct set</span>, behind your proxy or with a certificate. Browsers that cannot reach it keep going through the API.</p>
	</div>
</SettingsSection>
