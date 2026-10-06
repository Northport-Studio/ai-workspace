<script lang="ts" module>
	export type AgentLoginPhase = "none" | "starting" | "awaiting_code" | "awaiting_device" | "verifying" | "authorized" | "error" | "expired";

	/** Where a sign-in stands. The API's `AgentLoginState` fits this shape. */
	export interface AgentLoginView {
		phase: AgentLoginPhase;
		/** Page to open at the provider. */
		url: string | null;
		/** Device flow: the code to type on that page. */
		userCode: string | null;
		error: string | null;
		/** The runner the sign-in runs on. */
		runner?: { id: string; name: string } | null;
		/** The online runners it could run on instead. */
		runners?: { id: string; name: string }[];
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Select from "../controls/Select.svelte";
	import Spinner from "../Spinner.svelte";
	import TextField from "../TextField.svelte";

	interface Props {
		/** The agent being signed in, e.g. `Claude Code`. */
		agentName: string;
		state: AgentLoginView;
		/** The code typed so far (paste-the-code flow). */
		code: string;
		/** The code was sent a while ago and nothing happened: say it can be pasted again. */
		stale?: boolean;
		/** A request is in flight: the submit and restart buttons spin. */
		busy?: boolean;
		/** Set when the sign-in failed because no runner is online: links to the Runners page. */
		runnersHref?: string;
		oncodechange: (code: string) => void;
		onsubmit: () => void;
		/** Start again, on `runnerId` when one was picked. */
		onrestart: (runnerId?: string) => void;
		/** Cancel while in progress; also "Done" once signed in unless `ondone` is set. */
		oncancel: () => void;
		ondone?: () => void;
		/** Copy the device code. Omit to hide the Copy button. */
		oncopy?: (text: string) => void;
	}

	// `state` is renamed so the `$state` rune stays unambiguous in this file.
	let { agentName, state: login, code, stale = false, busy = false, runnersHref, oncodechange, onsubmit, onrestart, oncancel, ondone, oncopy }: Props = $props();

	const phase = $derived(login.phase);
	const pasting = $derived(phase === "awaiting_code" || phase === "verifying");
	const runners = $derived(login.runners ?? []);
	// A failed sign-in starts again on another runner by default: the one it ran on is likely the one that failed.
	let picked = $state<string | null>(null);
	const retryOn = $derived(picked && runners.some((r) => r.id === picked) ? picked : (runners.find((r) => r.id !== login.runner?.id) ?? runners[0])?.id);

	const LINK = "inline-flex max-w-full items-center justify-center gap-[7px] rounded-[8px] bg-accent px-[13px] py-[8px] text-[12.5px] font-semibold leading-none text-white transition-[filter] duration-100 hover:brightness-110";
	const STEP = "grid h-[20px] w-[20px] flex-none place-items-center rounded-full bg-hover-3 font-mono text-[10.5px] font-semibold text-fg-2";
</script>

<!-- Button has no `target`, so the provider link is an anchor drawn like a small primary button. -->
{#snippet open(label: string)}
	{#if login.url}
		<a href={login.url} target="_blank" rel="noopener noreferrer" class={LINK}>{label} →</a>
	{/if}
{/snippet}

<div class="flex flex-col gap-[14px] text-fg" data-login-phase={phase} aria-live="polite">
	{#if phase === "starting" || phase === "none"}
		<div class="flex items-center gap-[10px] rounded-[10px] bg-input px-[13px] py-[14px] text-[13px] text-fg-3">
			<Spinner size={13} />
			<span>Starting the {agentName} sign-in on {login.runner ? login.runner.name : "a runner"}…</span>
		</div>
	{:else if pasting}
		<div class="flex gap-[11px]">
			<span class={STEP}>1</span>
			<div class="flex min-w-0 flex-1 flex-col items-start gap-[9px]">
				<span class="text-[13.5px] leading-[1.45]">Open the {agentName} sign-in page and approve access.</span>
				{@render open("Open the sign-in page")}
				{#if login.url}<span class="max-w-full select-all truncate font-mono text-[11.5px] text-fg-5" title={login.url}>{login.url}</span>{/if}
			</div>
		</div>
		<div class="flex gap-[11px]">
			<span class={STEP}>2</span>
			<div class="flex min-w-0 flex-1 flex-col gap-[9px]">
				<span class="text-[13.5px] leading-[1.45]">Paste the code it shows you.</span>
				<div class="flex items-start gap-[8px]">
					<TextField class="min-w-0 flex-1" size="sm" mono name="agent-login-code" autocomplete="off" placeholder="Paste the code" value={code} oninput={oncodechange} onenter={() => code.trim() && onsubmit()} />
					<Button size="sm" class="h-[38px]" loading={busy} disabled={!code.trim()} onclick={() => onsubmit()}>Submit</Button>
				</div>
				{#if phase === "verifying"}
					<div class="flex items-center gap-[8px] text-[12px] leading-[1.45] {stale ? 'text-amber' : 'text-fg-4'}" role="status">
						<Spinner size={10} />
						<span>{stale ? "Still checking… paste the code again if it was wrong." : "Checking the code…"}</span>
					</div>
				{/if}
			</div>
		</div>
	{:else if phase === "awaiting_device"}
		<span class="text-[13.5px] leading-[1.45]">Open the {agentName} sign-in page and enter this code. The sign-in finishes on its own once you approve.</span>
		<div class="flex flex-wrap items-center gap-[10px] rounded-[10px] border border-line bg-input px-[14px] py-[12px]">
			<span class="min-w-0 flex-1 select-all break-all font-mono text-[24px] font-semibold tracking-[.08em]" data-login-user-code>{login.userCode ?? "—"}</span>
			{#if oncopy && login.userCode}<Button variant="soft" size="sm" onclick={() => oncopy(login.userCode ?? "")}>Copy</Button>{/if}
		</div>
		<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[8px]">
			{@render open("Open the sign-in page")}
			<span class="flex items-center gap-[8px] text-[12px] text-fg-4" role="status"><Spinner size={10} />Waiting for approval…</span>
		</div>
	{:else if phase === "authorized"}
		<div class="flex items-center gap-[10px] rounded-[10px] bg-green-tint/12 px-[13px] py-[12px] text-[13.5px] text-green">
			<span aria-hidden="true">✓</span>
			<span>Signed in to {agentName}. Its chats and projects now run as you.</span>
		</div>
	{:else}
		<div class="flex flex-col gap-[6px] rounded-[10px] border border-red-tint/30 bg-red-tint/12 px-[13px] py-[11px] text-[12.5px] leading-[1.5] text-red-text" role="alert">
			<span>{login.error ?? (phase === "expired" ? "The sign-in took too long. Start again." : "The sign-in did not finish.")}</span>
			{#if login.runner}<span class="text-fg-4">Ran on {login.runner.name}.</span>{/if}
			{#if runnersHref}<a href={runnersHref} class="self-start underline underline-offset-2">Open Runners</a>{/if}
		</div>
		{#if runners.length > 1 && retryOn}
			<Select label="Runner" full value={retryOn} options={runners.map((r) => ({ value: r.id, label: r.name, hint: r.id === login.runner?.id ? "tried" : undefined }))} onchange={(v) => (picked = v)} />
		{/if}
	{/if}

	<div class="flex items-center justify-end gap-[8px]">
		{#if phase === "authorized"}
			<Button variant="light" size="sm" onclick={() => (ondone ?? oncancel)()}>Done</Button>
		{:else}
			<Button variant="ghost" size="sm" onclick={() => oncancel()}>Cancel</Button>
			{#if phase === "error" || phase === "expired"}
				<Button size="sm" loading={busy} onclick={() => onrestart(runners.length > 1 ? retryOn : undefined)}>Start again</Button>
			{/if}
		{/if}
	</div>
</div>
