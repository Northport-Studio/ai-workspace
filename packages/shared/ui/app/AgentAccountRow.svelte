<script lang="ts" module>
	export type AgentAccountStatus = "pending" | "active" | "expired";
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
		/** This is the account the agent's turns run with. */
		active?: boolean;
		/** An action on this row is in flight: its buttons lock. */
		busy?: boolean;
		/** Sign in (pending) or sign in again (expired, or to refresh). Omit to hide the button. */
		onsignin?: () => void;
		/** Make this the account turns run with. Shown for signed-in accounts that are not active. */
		onuse?: () => void;
		onremove?: () => void;
	}

	let { agentName, label, status, active = false, busy = false, onsignin, onuse, onremove }: Props = $props();

	const STATUS: Record<AgentAccountStatus, { text: string; tone: PillTone }> = {
		pending: { text: "Not signed in", tone: "muted" },
		active: { text: "Signed in", tone: "green" },
		expired: { text: "Sign-in expired", tone: "amber" },
	};
	const info = $derived(STATUS[status]);
	const showLabel = $derived(!!label && label.trim().toLowerCase() !== agentName.trim().toLowerCase());
</script>

<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[8px] px-[2px] py-[10px]">
	<div class="flex min-w-[150px] flex-1 flex-col gap-[3px]">
		<div class="flex min-w-0 items-center gap-[8px]">
			<span class="min-w-0 truncate text-[14px] font-medium text-fg">{agentName}</span>
			{#if active && status === "active"}<Badge tone="accent">ACTIVE</Badge>{/if}
		</div>
		{#if showLabel}<span class="truncate text-[12px] text-fg-4">{label}</span>{/if}
	</div>
	<Pill tone={info.tone}>{info.text}</Pill>
	<div class="ml-auto flex flex-none items-center gap-[4px]">
		{#if onsignin}
			<Button variant={status === "active" ? "ghost" : "soft"} size="xs" disabled={busy} onclick={() => onsignin()}>{status === "pending" ? "Sign in" : "Sign in again"}</Button>
		{/if}
		{#if onuse && status === "active" && !active}
			<Button variant="ghost" size="xs" disabled={busy} onclick={() => onuse()}>Use this</Button>
		{/if}
		{#if onremove}
			<Button variant="ghost" size="xs" disabled={busy} onclick={() => onremove()}>Remove</Button>
		{/if}
	</div>
</div>
