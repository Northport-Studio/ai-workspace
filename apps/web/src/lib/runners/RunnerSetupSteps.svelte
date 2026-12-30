<script lang="ts">
	/*
	 * The steps that get a runner registered with a setup token online (an official runner an instance admin made, a
	 * rotated token), per way of running it, and how far it got: a runner's settings until a machine has connected.
	 * Machines are otherwise connected with Connect a machine and `yard connect`, with no token to copy.
	 */
	import { Button, Icon, Segmented } from "@yard/shared/ui";
	import type { CreatedRunner, Runner } from "#lib/state/runners.svelte.ts";
	import { MACHINE_MODES, type MachineMode, MULTI_PLATFORMS, multiPlatform, type Platform, registerSteps, saveMachineMode, STUCK_COMMANDS, stillNotOnline, waitPhase, waitText } from "./register-steps.ts";
	import { runnerSetupSteps } from "./runner-setup-steps.svelte.ts";

	interface Props {
		result: CreatedRunner;
		/** The runner from the live list, so the last step follows it. */
		runner: Runner | undefined;
		/** For "still not online": the page's clock. */
		now: number;
		platform: Platform;
		/** Single runner machine (install one) or multi runner machine (add this org to the runner that is there). */
		mode: MachineMode;
	}

	let { result, runner, now, platform = $bindable(), mode = $bindable() }: Props = $props();

	const PLATFORMS = [
		{ value: "unix", label: "Terminal" },
		{ value: "windows", label: "PowerShell" },
		{ value: "installed", label: "CLI" },
		{ value: "compose", label: "Docker Compose" },
	];
	const MODES = MACHINE_MODES.map(({ value, label }) => ({ value, label }));
	const { orgId, copyStep, copyLine } = runnerSetupSteps();
	/** A multi runner machine has the CLI already: no installer, so only the command or its compose variant. */
	const platforms = $derived(mode === "multi" ? PLATFORMS.filter((p) => MULTI_PLATFORMS.includes(p.value as Platform)) : PLATFORMS);
	const shownPlatform = $derived(mode === "multi" ? multiPlatform(platform) : platform);
	const modeNote = $derived(MACHINE_MODES.find((m) => m.value === mode)!.note);

	function chooseMode(value: MachineMode) {
		mode = value;
		saveMachineMode(value);
	}
	const phase = $derived(waitPhase(runner));
	const stuck = $derived(stillNotOnline(runner, now));
</script>

<div class="flex min-w-0 flex-col gap-[12px]" data-runner-command>
	<div class="flex min-w-0 flex-col gap-[6px]" data-runner-machine={mode}>
		<div class="max-w-full overflow-x-auto"><Segmented items={MODES} value={mode} onchange={(v) => chooseMode(v as MachineMode)} label="Which machine" /></div>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{modeNote}</span>
	</div>
	<div class="max-w-full overflow-x-auto"><Segmented items={platforms} value={shownPlatform} onchange={(v) => (platform = v as Platform)} label="How to run it" /></div>
	<ol class="m-0 flex list-none flex-col gap-[14px] p-0">
		{#each registerSteps(mode, shownPlatform, result, orgId) as step, i (step.id)}
			<li class="flex min-w-0 gap-[10px]" data-runner-step={step.id}>
				<span class="flex h-[20px] w-[20px] flex-none items-center justify-center rounded-full border border-line text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{i + 1}</span>
				<div class="flex min-w-0 flex-1 flex-col gap-[7px]">
					<span class="text-(length:--text-md)/(--lh) font-medium text-fg">{step.title}</span>
					{#if step.id === "wait"}
						<div class="flex items-start gap-[9px] rounded-(--r-3) bg-bg px-[12px] py-[10px] text-(length:--text-sm)/(--lh)" data-runner-wait={phase}>
							<span class="mt-[2px] flex-none {phase === 'problem' ? 'text-danger-text' : phase === 'online' ? 'text-ok-text' : phase === 'checked' ? 'text-warn-text' : 'text-(--text-2)'}"><Icon name={phase === "problem" ? "x-circle" : phase === "online" ? "check-circle" : phase === "checked" ? "alert" : "clock"} size={16} /></span>
							<span class="{phase === 'problem' ? 'text-danger-text' : phase === 'online' ? 'text-fg' : 'text-(--text-2)'}">{waitText(phase, runner)}</span>
						</div>
						{#if stuck}
							<div class="flex flex-col gap-[7px] text-(length:--text-sm)/(--lh) text-(--text-2)" data-runner-stuck>
								<span>Still not online? On the machine run <code class="font-mono text-(--text-2)">yard runner up</code> to carry on, or <code class="font-mono text-(--text-2)">yard runner service logs</code> to see why.</span>
								<div class="flex flex-wrap gap-[8px]">
									{#each STUCK_COMMANDS as line (line)}
										<Button variant="secondary" size="sm" onclick={() => copyLine(line)}>Copy {line}</Button>
									{/each}
								</div>
							</div>
						{/if}
					{:else}
						{#if step.body}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{step.body}</span>{/if}
						{#if step.items}
							<ul class="m-0 flex list-disc flex-col gap-[4px] pl-[18px] text-(length:--text-sm)/(--lh) text-(--text-2)">
								{#each step.items as item (item)}<li>{item}</li>{/each}
							</ul>
						{/if}
						{#if step.code}
							{#if step.code.kind === "file"}
								<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
								<code tabindex="0" aria-label="Docker Compose file" class="max-h-[180px] select-all overflow-auto whitespace-pre rounded-(--r-3) border border-line bg-bg p-[12px] font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" data-runner-compose>{step.code.text}</code>
							{:else}
								<code class="select-all whitespace-pre-wrap break-all rounded-(--r-3) border border-line bg-bg p-[12px] font-mono text-(length:--text-sm)/(--lh) text-fg">{step.code.text}</code>
							{/if}
						{/if}
						{#if step.code || step.link}
							<div class="flex min-w-0 flex-wrap items-center gap-[10px]">
								{#if step.code}<Button variant="secondary" size="sm" class="flex-none" onclick={() => copyStep(step.code!)}>{step.code.copyLabel}</Button>{/if}
								{#if step.link}<a class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh) text-accent-text underline-offset-2 hover:underline" href={step.link.href} target="_blank" rel="noreferrer">{step.link.label}</a>{/if}
							</div>
						{/if}
						{#if step.note}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{step.note}</span>{/if}
					{/if}
				</div>
			</li>
		{/each}
	</ol>
</div>
