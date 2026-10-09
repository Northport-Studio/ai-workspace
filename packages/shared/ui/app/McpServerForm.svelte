<script lang="ts">
	/*
	 * Adding an MCP server for agents: a name, HTTP (a URL and secret headers) or stdio (a command run in the box,
	 * with secret environment variables). Secret values are typed once; Yard seals them and never shows them again.
	 */
	import Button from "../Button.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import TextField from "../TextField.svelte";

	interface Row {
		name: string;
		value: string;
	}

	interface Props {
		name: string;
		transport: "http" | "stdio";
		url: string;
		command: string;
		args: string;
		secrets: Row[];
		busy?: boolean;
		error?: string | null;
		onchange: (patch: Partial<{ name: string; transport: "http" | "stdio"; url: string; command: string; args: string; secrets: Row[] }>) => void;
		onsubmit: () => void;
		oncancel: () => void;
	}

	let { name, transport, url, command, args, secrets, busy = false, error = null, onchange, onsubmit, oncancel }: Props = $props();

	const row = (i: number, patch: Partial<Row>) => onchange({ secrets: secrets.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
	const ready = $derived(!!name.trim() && (transport === "http" ? /^https?:\/\//.test(url.trim()) : !!command.trim()));
</script>

<div class="flex flex-col gap-[12px] rounded-panel border border-line bg-surface px-[15px] py-[13px]" data-mcp-form>
	<div class="flex flex-wrap items-end gap-[10px]">
		<div class="min-w-[180px] flex-1">
			<TextField label="Name" name="mcp-name" value={name} mono size="sm" placeholder="docs" hint="Agents see it as this server: lower case, no spaces." oninput={(value) => onchange({ name: value.toLowerCase() })} />
		</div>
		<Segmented label="Transport" items={[{ value: "http", label: "HTTP" }, { value: "stdio", label: "Command" }]} value={transport} onchange={(value) => onchange({ transport: value as "http" | "stdio", secrets: [{ name: value === "http" ? "Authorization" : "", value: "" }] })} />
	</div>
	{#if transport === "http"}
		<TextField label="URL" name="mcp-url" value={url} mono size="sm" placeholder="https://mcp.example.com/mcp" oninput={(value) => onchange({ url: value })} />
	{:else}
		<div class="flex flex-wrap gap-[10px]">
			<div class="min-w-[160px] flex-1"><TextField label="Command" name="mcp-command" value={command} mono size="sm" placeholder="npx" oninput={(value) => onchange({ command: value })} /></div>
			<div class="min-w-[200px] flex-[2]"><TextField label="Arguments" name="mcp-args" value={args} mono size="sm" placeholder="-y @upstash/context7-mcp" hint="Run inside the workspace's box." oninput={(value) => onchange({ args: value })} /></div>
		</div>
	{/if}
	<div class="flex flex-col gap-[8px]">
		<span class="text-small text-fg-muted">{transport === "http" ? "Secret headers" : "Secret environment variables"}</span>
		{#each secrets as secret, i (i)}
			<div class="flex flex-wrap items-center gap-[8px]" data-mcp-secret>
				<div class="w-[180px]"><TextField value={secret.name} mono size="sm" inset placeholder={transport === "http" ? "Authorization" : "API_KEY"} oninput={(value) => row(i, { name: value })} /></div>
				<div class="min-w-[200px] flex-1"><TextField value={secret.value} type="password" mono size="sm" inset autocomplete="off" placeholder={transport === "http" ? "Bearer …" : "Value"} oninput={(value) => row(i, { value })} /></div>
				<Button variant="ghost" size="sm" onclick={() => onchange({ secrets: secrets.filter((_, j) => j !== i) })}>Remove</Button>
			</div>
		{/each}
		<div><Button variant="ghost" size="sm" onclick={() => onchange({ secrets: [...secrets, { name: "", value: "" }] })}>Add {transport === "http" ? "header" : "variable"}</Button></div>
	</div>
	{#if error}<span class="text-small text-danger-text">{error}</span>{/if}
	<div class="flex flex-wrap justify-end gap-[8px]">
		<Button variant="ghost" size="sm" disabled={busy} onclick={oncancel}>Cancel</Button>
		<Button variant="primary" size="sm" loading={busy} disabled={!ready} onclick={onsubmit}>Add server</Button>
	</div>
</div>
