<script lang="ts">
	/*
	 * One MCP server agents get (Settings → Integrations → Agent tools): its name as agents see it, where it is, the
	 * secrets it is sent (names and ends only), on or off, and what the last Test listed.
	 */
	import Button from "../Button.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import Toggle from "../Toggle.svelte";

	interface Props {
		name: string;
		transport: "http" | "stdio";
		/** The URL, or the command with its arguments. */
		target: string;
		/** Header or variable names with the end of their value: `Authorization …a1b2`. */
		secrets: string[];
		enabled: boolean;
		/** Left out: read-only (an organization's member). */
		editable?: boolean;
		busy?: boolean;
		/** Test can run (a ready workspace was chosen). */
		canTest?: boolean;
		/** The last Test: the tools it listed, or why it failed. */
		test?: { ok: boolean; tools: string[]; error: string | null } | null;
		ontoggle?: (enabled: boolean) => void;
		ontest?: () => void;
		onremove?: () => void;
	}

	let { name, transport, target, secrets, enabled, editable = true, busy = false, canTest = false, test = null, ontoggle, ontest, onremove }: Props = $props();
</script>

<div class="flex flex-col gap-[10px] rounded-panel border border-line bg-surface px-[15px] py-[13px]" data-mcp-server={name} data-enabled={enabled ? "true" : "false"}>
	<div class="flex flex-wrap items-start gap-x-[12px] gap-y-[8px]">
		<div class="flex min-w-[180px] flex-1 flex-col gap-[3px]">
			<div class="flex flex-wrap items-center gap-[8px]">
				<span class="font-mono text-body font-medium text-fg">{name}</span>
				<Tag>{transport === "http" ? "HTTP" : "Command"}</Tag>
				{#if !enabled}<Status tone="neutral" label="Off" />{/if}
			</div>
			<span class="truncate font-mono text-small text-fg-muted" title={target}>{target}</span>
			{#if secrets.length}<span class="font-mono text-small text-fg-muted">{secrets.join(" · ")}</span>{/if}
		</div>
		<div class="flex flex-wrap items-center gap-[8px]">
			{#if editable}<Toggle checked={enabled} label="Agents get {name}" disabled={busy} onchange={(on) => ontoggle?.(on)} />{/if}
			<Button variant="secondary" size="sm" disabled={busy || !canTest} loading={busy && !!ontest} onclick={() => ontest?.()}>Test</Button>
			{#if editable}<Button variant="danger" size="sm" disabled={busy} onclick={() => onremove?.()}>Remove</Button>{/if}
		</div>
	</div>
	{#if test}
		{#if test.ok}
			<span class="text-small text-fg-muted" data-mcp-test="ok">{test.tools.length ? `${test.tools.length} tool${test.tools.length === 1 ? "" : "s"}: ${test.tools.join(", ")}` : "Reached, but it offers no tools."}</span>
		{:else}
			<span class="text-small text-danger-text" data-mcp-test="failed">{test.error ?? "It could not be reached."}</span>
		{/if}
	{/if}
</div>
