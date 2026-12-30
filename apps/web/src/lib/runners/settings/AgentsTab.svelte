<script lang="ts">
	/* How many agent turns run at once, and when new ones wait for the machine's load. */
	import { Button, SettingRow, SettingsSection, TextField } from "@yard/shared/ui";
	import { DEFAULT_AGENT_CONCURRENCY } from "#lib/format/runners.ts";
	import type { LoadForm, RunnerLoadSettings as LoadSettings } from "../load.svelte.ts";
	import RunnerLoadSettings from "../RunnerLoadSettings.svelte";

	interface Props {
		/** The limit as typed, and what it parses to (undefined: not a valid number, null: the runner's own). */
		limitText: string;
		limitValue: number | null | undefined;
		/** The saved limit. */
		saved: number | null;
		/** More agents than the machine's memory fits; said, never blocked. */
		limitNote?: string | null;
		limitBusy?: boolean;
		onlimitinput: (text: string) => void;
		onsavelimit: () => void;
		loadForm: LoadForm;
		loadBusy?: boolean;
		onsaveload: (value: LoadSettings) => void;
	}

	let { limitText, limitValue, saved, limitNote = null, limitBusy = false, onlimitinput, onsavelimit, loadForm, loadBusy = false, onsaveload }: Props = $props();
</script>

<SettingsSection title="Agents at once" description="How many agent turns this computer runs at the same time. Further ones wait in the queue; the chat shows their position.">
	<SettingRow label="Agents at once" description="Empty: the computer's own setting, {DEFAULT_AGENT_CONCURRENCY} unless the machine sets RUNNER_AGENT_CONCURRENCY. More agents need more memory and CPU.">
		<div class="flex flex-wrap items-center gap-[6px]" data-runner-limit>
			<TextField size="sm" placeholder={String(DEFAULT_AGENT_CONCURRENCY)} value={limitText} oninput={onlimitinput} error={limitValue === undefined ? "A number from 1 to 64" : undefined} />
			<Button variant="secondary" size="sm" loading={limitBusy} disabled={limitValue === undefined || limitValue === saved} onclick={onsavelimit}>Save</Button>
			{#if limitNote}<span class="basis-full text-(length:--text-sm)/(--lh) text-warn-text" data-runner-limit-note>{limitNote}</span>{/if}
		</div>
	</SettingRow>
</SettingsSection>

<SettingsSection title="Load" description="Above either threshold, new agent turns wait in this computer's queue (the chat says why and where they are) and start one at a time once the load is down. Turns already running finish.">
	<RunnerLoadSettings form={loadForm} busy={loadBusy} onsave={onsaveload} />
</SettingsSection>
