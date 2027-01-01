<script lang="ts">
	/*
	 * The two steps of connecting a machine, in the Connect a machine dialog and the setup wizard: install Yard (the
	 * desktop app, or one command per system; no token, nothing to keep secret), then connect it (`yard connect`, or
	 * Connect in the app, shows a code; typed here it opens the confirmation page).
	 */
	import { Banner, Button, Icon, Segmented, TextField } from "@yard/shared/ui";
	import { type ConnectMachineState, INSTALL_WAYS } from "./connect-machine.svelte.ts";
	import DesktopDownloadButtons from "./DesktopDownloadButtons.svelte";

	interface Props {
		state: ConnectMachineState;
	}

	let { state }: Props = $props();

	const downloads = $derived(state.downloads);
</script>

{#snippet command(text: string)}
	<div class="flex min-w-0 items-center gap-3 rounded-(--r-2) border border-line bg-bg-subtle py-2 pl-3.5 pr-2" data-connect-command>
		<code class="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-(length:--text-sm)/(--lh) text-fg">{text}</code>
		<Button variant="ghost" size="xs" onclick={() => state.copy(text)}><Icon name="copy" size={14} />Copy</Button>
	</div>
{/snippet}

<ol class="m-0 flex list-none items-center gap-2.5 p-0 text-(length:--text-sm)/(--lh)" aria-label="Steps" data-connect-steps={state.step}>
	<li class={["flex items-center gap-2", state.step === 1 && "font-semibold"]}>
		<span class={["grid size-[22px] place-items-center rounded-full border text-(length:--text-sm)/(--lh) font-semibold", state.step === 1 ? "border-accent bg-accent text-accent-contrast" : "border-ok bg-ok-bg text-ok-text"]}>{#if state.step === 1}1{:else}<Icon name="check" size={12} />{/if}</span>Install Yard
	</li>
	<li class="h-px w-9 bg-line-strong" aria-hidden="true"></li>
	<li class={["flex items-center gap-2", state.step === 2 && "font-semibold"]}>
		<span class={["grid size-[22px] place-items-center rounded-full border text-(length:--text-sm)/(--lh) font-semibold", state.step === 2 ? "border-accent bg-accent text-accent-contrast" : "border-line-strong"]}>2</span>Connect
	</li>
</ol>

{#if state.step === 1}
	<Segmented items={INSTALL_WAYS.map((w) => ({ value: w.value, label: w.label }))} value={state.way} onchange={(v) => (state.way = v as typeof state.way)} label="How to install" />
	{#if state.way === "desktop"}
		<div class="flex flex-col gap-3" data-connect-way="desktop">
			<p class="m-0 text-(length:--text-sm)/(--lh)">For this computer or any PC with a screen. The app keeps it connected, shows what runs on it and asks before anything uses its screen.</p>
			{#if downloads}
				<DesktopDownloadButtons {downloads} />
			{:else}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">This Yard publishes no desktop app. Use a command instead.</p>
			{/if}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Open it once installed and press Connect: that is the next step.</p>
		</div>
	{:else if state.installCommand}
		<div class="flex flex-col gap-2" data-connect-way={state.way}>
			<p class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">{state.way === "docker" ? "In a folder on the server" : state.way === "windows" ? "In PowerShell on the machine" : "In a terminal on the machine"}</p>
			{@render command(state.installCommand)}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">
				{state.way === "docker" ? "Runs Yard as a container, started again with the server." : "Installs the yard command: the CLI, the service that connects this computer and what the app uses, in one."} No token, nothing to keep secret. Workspaces run in Docker containers; the installer checks for it and helps.
			</p>
		</div>
	{/if}
	<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">A machine needs 2 CPUs and 4 GB of memory for one agent at a time. <a class="text-accent-text underline-offset-2 hover:underline" href="/docs/install/runner#sizing">Sizes</a></p>
{:else}
	<div class="flex flex-col gap-2">
		<p class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">{state.way === "docker" ? "In the same folder" : "On the machine, run"}</p>
		{@render command(state.connectCommand)}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">In the desktop app, press Connect. Either way it shows a code and opens this browser, where you choose what it may do.</p>
	</div>
	<div class="flex flex-col gap-2">
		<TextField label="Or type the code it shows" mono placeholder="K7QM-4P2X" value={state.code} error={state.codeError} oninput={(v) => ((state.code = v), (state.codeError = null))} onenter={() => state.openCode()} data={{ "data-connect-code-input": "" }} />
		<span><Button variant="secondary" size="sm" disabled={!state.code.trim()} onclick={() => state.openCode()}>Open</Button></span>
	</div>
	<Banner tone="info">
		It connects to this Yard, <strong class="font-semibold">{state.server}</strong>{state.official ? " (official)" : ""}. A machine without a browser (a server, Docker) prints the link and the code; open the link here.
	</Banner>
{/if}
