<script lang="ts">
	/* Agent tools: the MCP servers agents get on Account → Integrations or Settings → Integrations. */
	import { Banner, Button, McpServerCard, McpServerForm, Select, SettingsHeading, Skeleton } from "@yard/shared/ui";
	import type { McpServersState } from "#lib/integrations/mcp-servers.svelte.ts";

	interface Props {
		servers: McpServersState;
		description: string;
	}

	let { servers, description }: Props = $props();

	const target = (s: { url: string | null; command: string | null; args: string[] }) => s.url ?? [s.command ?? "", ...s.args].join(" ");
	const secrets = (s: { headers: Record<string, { hint: string }>; env: Record<string, { hint: string }> }) => Object.entries({ ...s.headers, ...s.env }).map(([name, ref]) => `${name} ${ref.hint}`);
	const unsupported = $derived(servers.unsupported.map((id) => id[0]!.toUpperCase() + id.slice(1)).join(" and "));
</script>

<SettingsHeading id="agent-tools" title="Agent tools" {description}>
	{#snippet aside()}
		{#if servers.canEdit && !servers.adding}<Button variant="outline" size="sm" onclick={() => servers.startAdding()}>Add MCP server</Button>{/if}
	{/snippet}
</SettingsHeading>
{#if servers.error}<Banner tone="red">{servers.error}</Banner>{/if}
{#if !servers.loaded}
	<Skeleton width={260} />
{:else}
	<div class="flex flex-col gap-[10px]" data-mcp-servers>
		{#if servers.adding}
			<McpServerForm
				{...servers.draft}
				busy={servers.busy === "new"}
				error={servers.formError}
				onchange={(patch) => (servers.draft = { ...servers.draft, ...patch })}
				onsubmit={() => void servers.add()}
				oncancel={() => (servers.adding = false)}
			/>
		{/if}
		{#each servers.servers as server (server.id)}
			{@const result = servers.tests[server.id]}
			<McpServerCard
				name={server.name}
				transport={server.transport}
				target={target(server)}
				secrets={secrets(server)}
				enabled={server.enabled}
				editable={servers.canEdit}
				busy={servers.busy === server.id}
				canTest={!!servers.workspaceId}
				test={result ? { ok: result.ok, tools: result.tools.map((t) => t.name), error: result.error } : null}
				ontoggle={(on) => void servers.setEnabled(server, on)}
				ontest={() => void servers.test(server)}
				onremove={() => void servers.remove(server)}
			/>
		{:else}
			{#if !servers.adding}<p class="m-0 text-[12.5px] leading-[1.5] text-fg-4">None yet. Connected services such as Luma reach agents as their own server by themselves.</p>{/if}
		{/each}
		{#if servers.servers.length && servers.workspaces.length > 1}
			<div class="flex items-center gap-[8px] text-[12px] text-fg-4">
				Test in
				<Select size="sm" label="Workspace to test in" hideLabel value={servers.workspaceId ?? ""} options={servers.workspaces.map((ws) => ({ value: ws.id, label: ws.name }))} onchange={(value) => (servers.workspaceId = value)} />
			</div>
		{/if}
	</div>
	{#if unsupported}<p class="m-0 mt-[12px] text-[12px] leading-[1.5] text-fg-4">{unsupported} turns run without MCP servers: {servers.unsupported.length === 1 ? "its" : "their"} CLI reads them only from the project or the home directory.</p>{/if}
{/if}
