<script lang="ts">
	/* The machine the runner is pinned to, and its token: rotating it, and the new one shown in place once rotated. */
	import { Banner, Button, Segmented, SettingRow, SettingsSection } from "@yard/shared/ui";
	import { addOrgCommand, MACHINE_MODES, type MachineMode, saveMachineMode } from "../register-steps.ts";
	import type { RotatedRunnerToken, Runner } from "#lib/state/runners.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	interface Props {
		runner: Runner;
		/** Set right after a rotation the runner took over its connection; dropped when the tab or the dialog closes. */
		rotated?: RotatedRunnerToken | null;
		onresetdevice: () => void;
		onrotate: () => void;
		onsetup: () => void;
		oncopy: (text: string) => void;
		/** For the multi runner machine command; a placeholder without it. */
		orgId?: string;
		/** The same Single / Multi runner machine tabs as the setup steps. */
		mode: MachineMode;
	}

	let { runner, rotated = null, onresetdevice, onrotate, onsetup, oncopy, orgId, mode = $bindable() }: Props = $props();
	const MODES = MACHINE_MODES.map(({ value, label }) => ({ value, label }));
	/** What to paste where the token is moved: the variables of a compose file, or `add-org` on a machine with a runner. */
	const rotatedText = $derived(rotated ? (mode === "multi" ? addOrgCommand(rotated.token, orgId) : rotated.compose.env) : "");

	const DEVICE_STATE: Record<string, string> = { pinned: "Pinned", unpinned: "Not pinned", pending: "Another machine waits" };

	const deviceLine = $derived(
		!runner.device
			? "None"
			: runner.device.state === "unpinned"
				? runner.version && runner.online
					? "Not pinned yet. Computers on Yard 0.7 or later pin themselves to their machine when they connect; update this one to pin it."
					: "Not pinned: the next machine that connects with its token is pinned."
				: [runner.device.hostname ?? "Unknown machine", runner.device.os].filter(Boolean).join(", "),
	);
	const lastRotated = $derived(runner.token ? ` Last rotated ${relativeTime(runner.token.rotatedAt)}.` : "");
	const rotatedBy = $derived(rotated?.runner.token?.rotatedBy?.name ?? null);
</script>

<SettingsSection title="Machine" description="The computer is pinned to the machine it first connected from: a copied token does not work anywhere else.">
	<SettingRow label="Machine" description={deviceLine} value={runner.device ? DEVICE_STATE[runner.device.state] : undefined}>
		{#if runner.device?.state === "pinned"}
			<Button variant="secondary" size="sm" onclick={onresetdevice}>Reset device</Button>
		{/if}
	</SettingRow>
</SettingsSection>

<SettingsSection title="Token" description="The token connects the machine to Yard.">
	{#if rotated}
		<div class="flex flex-col gap-[10px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-runner-rotated="delivered">
			<Banner>{runner.name} saved the new token and stays connected. Nothing to do on the machine.</Banner>
			{#if rotated.fromEnv}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">
					This computer reads its token from RUNNER_TOKEN. It keeps working, also after a restart, but set the new value where it is configured when convenient. It is shown only now.
				</p>
				<div class="flex min-w-0 flex-col gap-[6px]" data-runner-machine={mode}>
					<div class="max-w-full overflow-x-auto"><Segmented items={MODES} value={mode} onchange={(v) => ((mode = v as MachineMode), saveMachineMode(mode))} label="Which machine" /></div>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{mode === "multi" ? "Moving it to a machine that is already a Yard computer for another organization: run this there instead of setting RUNNER_TOKEN." : "Set this in the computer's compose file or environment."}</span>
				</div>
				<code class="select-all whitespace-pre-wrap break-all rounded-(--r-3) border border-line bg-bg p-[12px] font-mono text-(length:--text-sm)/(--lh) text-fg">{rotatedText}</code>
			{/if}
			<div class="flex flex-wrap items-center gap-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)">
				{#if rotated.fromEnv}<Button variant="secondary" size="sm" onclick={() => oncopy(rotatedText)}>Copy</Button>{/if}
				<span>Rotated just now{rotatedBy ? ` by ${rotatedBy}` : ""}</span>
			</div>
		</div>
	{:else}
		<SettingRow
			label="Rotate token"
			description={runner.setupPending
				? "Not set up yet: no machine has connected with its setup token. The setup steps show the token again."
				: `Rotate it when it may have leaked, or when someone who had it leaves. The old token stops working.${lastRotated}`}
		>
			<div class="flex flex-wrap items-center gap-[6px]">
				{#if runner.setupPending}<Button variant="secondary" size="sm" onclick={onsetup}>Setup steps</Button>{/if}
				<Button variant="secondary" size="sm" onclick={onrotate}>Rotate token</Button>
			</div>
		</SettingRow>
	{/if}
</SettingsSection>
