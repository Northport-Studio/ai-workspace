<script lang="ts">
	/* The command (or compose variables) that connects a machine with a runner token, for each way of running it. */
	import { Button, Segmented } from "@yard/shared/ui";
	import { copyText } from "#lib/state/nav.ts";
	import type { CreatedRunner } from "#lib/state/runners.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import type { Platform } from "./register-steps.ts";

	interface Props {
		result: Pick<CreatedRunner, "installCommand" | "installCommandWindows" | "command" | "compose">;
		platform: Platform;
	}

	let { result, platform = $bindable() }: Props = $props();

	const PLATFORMS = [
		{ value: "unix", label: "Terminal" },
		{ value: "windows", label: "PowerShell" },
		{ value: "installed", label: "CLI" },
		{ value: "compose", label: "Docker Compose" },
	];
	const command = $derived(platform === "unix" ? result.installCommand : platform === "windows" ? result.installCommandWindows : platform === "compose" ? result.compose.env : result.command);
	const hint = $derived(
		platform === "unix"
			? "Paste into a terminal on the machine. It downloads the runner and connects it with the new token."
			: platform === "windows"
				? "Paste into PowerShell on the machine, with Docker Desktop running. Windows support is experimental."
				: platform === "compose"
					? "Set these two variables where the compose file is deployed, and redeploy it."
					: "On a machine that already has the yard CLI.",
	);

	async function copyCommand() {
		if (await copyText(command)) toasts.show(platform === "compose" ? "Variables copied" : "Command copied");
		else toasts.show("Copy failed. Select the command and copy it by hand.", "error");
	}

	async function copyCompose() {
		if (await copyText(result.compose.file)) toasts.show("Compose file copied");
		else toasts.show("Copy failed. Select the file and copy it by hand.", "error");
	}
</script>

<div class="flex flex-col gap-[10px]" data-runner-command>
	<div class="max-w-full overflow-x-auto"><Segmented items={PLATFORMS} value={platform} onchange={(v) => (platform = v as Platform)} label="How to run it" /></div>
	<code class="select-all whitespace-pre-wrap break-all rounded-panel border border-line bg-bg p-[12px] font-mono text-small text-fg">{command}</code>
	<div class="flex items-start gap-[10px]">
		<Button variant="secondary" size="sm" class="flex-none" onclick={copyCommand}>{platform === "compose" ? "Copy variables" : "Copy command"}</Button>
		<span class="text-small text-fg-muted">{hint}</span>
	</div>
	{#if platform === "compose"}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<code tabindex="0" aria-label="Docker Compose file" class="max-h-[180px] select-all overflow-auto whitespace-pre rounded-panel border border-line bg-bg p-[12px] font-mono text-small text-fg-muted" data-runner-compose>{result.compose.file}</code>
		<div class="flex items-center gap-[10px]">
			<Button variant="secondary" size="sm" class="flex-none" onclick={copyCompose}>Copy compose file</Button>
			<a class="truncate font-mono text-small text-accent-text underline-offset-2 hover:underline" href={result.compose.url} target="_blank" rel="noreferrer">{result.compose.url}</a>
		</div>
	{/if}
</div>
