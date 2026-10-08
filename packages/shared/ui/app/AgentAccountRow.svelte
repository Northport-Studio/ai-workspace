<script lang="ts" module>
	export type AgentAccountStatus = "pending" | "active" | "expired";
	/** How the account gets in: the agent's own sign-in, or a key from the provider's console. */
	export type AgentAccountAuth = "login" | "api_key";
</script>

<script lang="ts">
	import Badge from "../Badge.svelte";
	import Button from "../Button.svelte";
	import Pill, { type PillTone } from "../Pill.svelte";

	interface Props {
		/** The agent this account belongs to, e.g. `Claude Code`. */
		agentName: string;
		/** The account's own label; hidden when it only repeats the agent name. */
		label?: string;
		status: AgentAccountStatus;
		/** `api_key`: the row says so, has no sign-in, and offers "Replace key" instead. */
		auth?: AgentAccountAuth;
		/** This is the account the agent's turns run with. */
		active?: boolean;
		/** An action on this row is in flight: its buttons lock. */
		busy?: boolean;
		/** Sign in (pending) or sign in again (expired, or to refresh). Omit to hide the button. Never shown for a key. */
		onsignin?: () => void;
		/** Give an account that runs on a key another key. Only shown for a key. */
		onreplace?: () => void;
		/** Make this the account turns run with. Shown for signed-in accounts that are not active and not pinned. */
		onuse?: () => void;
		/** Workspaces this account is pinned to (display names): it runs only there. */
		pinnedTo?: string[];
		onremove?: () => void;
	}

	let { agentName, label, status, auth = "login", active = false, busy = false, onsignin, onreplace, onuse, pinnedTo = [], onremove }: Props = $props();

	const STATUS: Record<AgentAccountStatus, { text: string; tone: PillTone }> = {
		pending: { text: "Not signed in", tone: "muted" },
		active: { text: "Signed in", tone: "green" },
		expired: { text: "Sign-in expired", tone: "amber" },
	};
	/** A key has nothing to sign in: it works, or the provider turned it down. */
	const KEY_STATUS: Record<AgentAccountStatus, { text: string; tone: PillTone }> = {
		pending: { text: "API key", tone: "muted" },
		active: { text: "API key", tone: "accent" },
		expired: { text: "Key rejected", tone: "amber" },
	};
	const byKey = $derived(auth === "api_key");
	const info = $derived((byKey ? KEY_STATUS : STATUS)[status]);
	const pinned = $derived(pinnedTo.length > 0);
	const showLabel = $derived(!!label && label.trim().toLowerCase() !== agentName.trim().toLowerCase());
</script>

<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[8px] px-[2px] py-[10px]" data-agent-auth={auth}>
	<div class="flex min-w-[150px] flex-1 flex-col gap-[3px]">
		<div class="flex min-w-0 items-center gap-[8px]">
			<span class="min-w-0 truncate text-small font-medium text-fg">{agentName}</span>
			{#if active && status === "active"}<Badge tone="accent">ACTIVE</Badge>{/if}
		</div>
		{#if showLabel}<span class="truncate text-small text-fg-muted">{label}</span>{/if}
		{#if byKey && status === "expired"}<span class="text-small text-warn-text" role="status">The provider rejected this key.</span>{/if}
	</div>
	{#if pinned}
		<span class="max-w-[220px] truncate" title={`Runs only in ${pinnedTo.join(", ")}`} data-agent-pinned>
			<Pill tone="accent">Only in {pinnedTo.length === 1 ? pinnedTo[0] : `${pinnedTo.length} workspaces`}</Pill>
		</span>
	{/if}
	<Pill tone={info.tone}>{info.text}</Pill>
	<div class="ml-auto flex flex-none items-center gap-[4px]">
		{#if byKey}
			{#if onreplace}<Button variant={status === "expired" ? "secondary" : "ghost"} size="sm" disabled={busy} onclick={() => onreplace()}>Replace key</Button>{/if}
		{:else if onsignin}
			<Button variant={status === "active" ? "ghost" : "secondary"} size="sm" disabled={busy} onclick={() => onsignin()}>{status === "pending" ? "Sign in" : "Sign in again"}</Button>
		{/if}
		{#if onuse && status === "active" && !active && !pinned}
			<Button variant="ghost" size="sm" disabled={busy} onclick={() => onuse()}>Use this</Button>
		{/if}
		{#if onremove}
			<Button variant="ghost" size="sm" disabled={busy} onclick={() => onremove()}>Remove</Button>
		{/if}
	</div>
</div>
