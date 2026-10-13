<script lang="ts" module>
	export type AgentAccountStatus = "pending" | "active" | "expired";
	/** How the account gets in: the agent's own sign-in, or a key from the provider's console. */
	export type AgentAccountAuth = "login" | "api_key";
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Status, { type StatusTone } from "../Status.svelte";
	import Tag from "../Tag.svelte";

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
		/** An API-key account's own endpoint: its host is shown beside the label. */
		baseUrl?: string | null;
		/** The one model the account runs, shown beside the label. */
		model?: string | null;
		/** Change the label, endpoint and model. Omit to hide the button. */
		onedit?: () => void;
		onremove?: () => void;
	}

	let { agentName, label, status, auth = "login", active = false, busy = false, onsignin, onreplace, onuse, pinnedTo = [], baseUrl = null, model = null, onedit, onremove }: Props = $props();

	const STATUS: Record<AgentAccountStatus, { text: string; tone: StatusTone }> = {
		pending: { text: "Not signed in", tone: "neutral" },
		active: { text: "Signed in", tone: "ok" },
		expired: { text: "Sign-in expired", tone: "warn" },
	};
	const byKey = $derived(auth === "api_key");
	const info = $derived(STATUS[status]);
	const pinned = $derived(pinnedTo.length > 0);
	const showLabel = $derived(!!label && label.trim().toLowerCase() !== agentName.trim().toLowerCase());
	/** `api.deepseek.com`, with the port when it names one (`ollama:11434`); the address itself when it does not parse. */
	const host = $derived.by(() => {
		if (!baseUrl) return null;
		try {
			return new URL(baseUrl).host;
		} catch {
			return baseUrl;
		}
	});
	const endpoint = $derived([host, model].filter(Boolean).join(" · "));
</script>

<div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-0.5 py-2.5" data-agent-auth={auth}>
	<div class="flex min-w-[150px] flex-1 flex-col gap-1">
		<div class="flex min-w-0 items-center gap-2">
			<span class="min-w-0 truncate text-body font-medium text-fg">{agentName}</span>
			{#if active && status === "active"}<Tag>In use</Tag>{/if}
		</div>
		{#if showLabel}<span class="truncate text-small text-fg-muted">{label}</span>{/if}
		{#if endpoint}<span class="truncate font-mono text-small text-fg-muted" title={baseUrl ?? undefined} data-agent-endpoint>{endpoint}</span>{/if}
		{#if byKey && status === "expired"}<span class="text-small text-warn-text" role="status">The provider rejected this key.</span>{/if}
	</div>
	{#if pinned}
		<span class="max-w-[220px] truncate" title={`Runs only in ${pinnedTo.join(", ")}`} data-agent-pinned>
			<Tag class="max-w-full overflow-hidden text-ellipsis">Only in {pinnedTo.length === 1 ? pinnedTo[0] : `${pinnedTo.length} workspaces`}</Tag>
		</span>
	{/if}
	{#if byKey}
		<Tag>API key</Tag>
		{#if status === "expired"}<Status tone="warn" label="Key rejected" />{/if}
	{:else}
		<Status tone={info.tone} label={info.text} />
	{/if}
	<div class="ml-auto flex flex-none items-center gap-1">
		{#if byKey}
			{#if onreplace}<Button variant={status === "expired" ? "secondary" : "ghost"} size="sm" disabled={busy} onclick={() => onreplace()}>Replace key</Button>{/if}
		{:else if onsignin}
			<Button variant={status === "active" ? "ghost" : "secondary"} size="sm" disabled={busy} onclick={() => onsignin()}>{status === "pending" ? "Sign in" : "Sign in again"}</Button>
		{/if}
		{#if onuse && status === "active" && !active && !pinned}
			<Button variant="ghost" size="sm" disabled={busy} onclick={() => onuse()}>Use this</Button>
		{/if}
		{#if onedit}
			<Button variant="ghost" size="sm" disabled={busy} onclick={() => onedit()}>Edit</Button>
		{/if}
		{#if onremove}
			<Button variant="ghost" size="sm" disabled={busy} onclick={() => onremove()}>Remove</Button>
		{/if}
	</div>
</div>
