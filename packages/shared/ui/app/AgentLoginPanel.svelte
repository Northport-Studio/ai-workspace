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
	import Icon from "../Icon.svelte";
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

	const STEP = "grid size-6 flex-none place-items-center rounded-full bg-(--press) text-(length:--text-sm)/(--lh) font-semibold text-fg";
</script>

<!-- The provider's page opens in a new tab. -->
{#snippet open(label: string, primary = true)}
	{#if login.url}
		<Button variant={primary ? "primary" : "secondary"} size="md" href={login.url} external>{label}<Icon name="external-link" size={16} /></Button>
	{/if}
{/snippet}

<div class="flex flex-col gap-[14px] text-fg" data-login-phase={phase} aria-live="polite">
	{#if phase === "starting" || phase === "none"}
		<div class="flex items-center gap-2.5 rounded-(--r-3) bg-bg-subtle px-3.5 py-3.5 text-(length:--text-md)/(--lh) text-(--text-2)">
			<Spinner size={16} />
			<span>Starting the {agentName} sign-in on {login.runner ? login.runner.name : "a computer"}…</span>
		</div>
	{:else if pasting}
		<div class="flex gap-[11px]">
			<span class={STEP}>1</span>
			<div class="flex min-w-0 flex-1 flex-col items-start gap-[9px]">
				<span class="text-(length:--text-md)/(--lh)">Open the {agentName} sign-in page and approve access.</span>
				<!-- Submit is this view's one primary action. -->
				{@render open("Open the sign-in page", false)}
				{#if login.url}<span class="max-w-full select-all truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" title={login.url}>{login.url}</span>{/if}
			</div>
		</div>
		<div class="flex gap-[11px]">
			<span class={STEP}>2</span>
			<div class="flex min-w-0 flex-1 flex-col gap-[9px]">
				<span class="text-(length:--text-md)/(--lh)">Paste the code it shows you.</span>
				<div class="flex items-start gap-[8px]">
					<TextField class="min-w-0 flex-1" size="sm" mono name="agent-login-code" autocomplete="off" placeholder="Paste the code" value={code} oninput={oncodechange} onenter={() => code.trim() && onsubmit()} />
					<Button variant="primary" size="lg" loading={busy} disabled={!code.trim()} onclick={() => onsubmit()}>Submit</Button>
				</div>
				{#if phase === "verifying"}
					<div class="flex items-center gap-[8px] text-(length:--text-sm)/(--lh) {stale ? 'text-warn-text' : 'text-(--text-2)'}" role="status">
						<Spinner size={14} />
						<span>{stale ? "Still checking… paste the code again if it was wrong." : "Checking the code…"}</span>
					</div>
				{/if}
			</div>
		</div>
	{:else if phase === "awaiting_device"}
		<span class="text-(length:--text-md)/(--lh)">Open the {agentName} sign-in page and enter this code. The sign-in finishes on its own once you approve.</span>
		<div class="flex flex-wrap items-center gap-[10px] rounded-(--r-3) border border-line bg-bg-subtle px-3.5 py-3">
			<span class="min-w-0 flex-1 select-all break-all font-mono text-h2 font-semibold" data-login-user-code>{login.userCode ?? "None"}</span>
			{#if oncopy && login.userCode}<Button variant="secondary" size="sm" onclick={() => oncopy(login.userCode ?? "")}>Copy</Button>{/if}
		</div>
		<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[8px]">
			{@render open("Open the sign-in page")}
			<span class="flex items-center gap-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)" role="status"><Spinner size={14} />Waiting for approval…</span>
		</div>
	{:else if phase === "authorized"}
		<div class="flex items-center gap-2.5 rounded-(--r-3) bg-ok-bg px-3.5 py-3 text-(length:--text-md)/(--lh) text-ok-text">
			<Icon name="circle-check" size={20} class="flex-none" />
			<span>Signed in to {agentName}. Its chats and projects now run as you.</span>
		</div>
	{:else}
		<div class="flex flex-col gap-[6px] rounded-(--r-3) border border-danger bg-danger-bg px-3.5 py-3 text-(length:--text-md)/(--lh) text-danger-text" role="alert">
			<span>{login.error ?? (phase === "expired" ? "The sign-in took too long. Start again." : "The sign-in did not finish.")}</span>
			{#if login.runner}<span class="text-fg">Ran on {login.runner.name}.</span>{/if}
			{#if runnersHref}<a href={runnersHref} class="self-start underline underline-offset-2">Open Computers</a>{/if}
		</div>
		{#if runners.length > 1 && retryOn}
			<Select label="Computer" full value={retryOn} options={runners.map((r) => ({ value: r.id, label: r.name, hint: r.id === login.runner?.id ? "Tried" : undefined }))} onchange={(v) => (picked = v)} />
		{/if}
	{/if}

	<div class="flex items-center justify-end gap-[8px]">
		{#if phase === "authorized"}
			<Button variant="primary" size="sm" onclick={() => (ondone ?? oncancel)()}>Done</Button>
		{:else}
			<Button variant="ghost" size="sm" onclick={() => oncancel()}>Cancel</Button>
			{#if phase === "error" || phase === "expired"}
				<Button variant="primary" size="sm" loading={busy} onclick={() => onrestart(runners.length > 1 ? retryOn : undefined)}>Start again</Button>
			{/if}
		{/if}
	</div>
</div>
