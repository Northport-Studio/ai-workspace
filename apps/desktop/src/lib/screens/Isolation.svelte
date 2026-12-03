<script lang="ts">
	/**
	 * Direct mode on Windows: whether workspaces are kept out of the owner's files (they run as a hidden account of their
	 * own, which Windows denies the owner's profile), and the folders outside the workspace the owner lets them use.
	 */
	import { Banner, Button, Checkbox, Status, TextField } from "@yard/shared/ui";
	import type { Isolation, Task } from "../types.ts";

	interface Props {
		isolation: Isolation;
		task: Task | null;
		onisolation: (on: boolean) => void;
		onfolder: (path: string, allow: boolean, write: boolean) => void;
	}
	let { isolation, task, onisolation, onfolder }: Props = $props();
	const busy = $derived(task?.kind === "isolation" && task.running);
	const failed = $derived(task?.kind === "isolation" && task.ok === false ? ([...task.events].reverse().find((e) => e.type === "detail") as { text: string } | undefined)?.text ?? "it did not work" : null);
	let confirming = $state(false);
	let path = $state("");
	let write = $state(false);
</script>

<section class="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4" data-isolation={isolation.on ? "on" : "off"}>
	<div class="flex flex-wrap items-center gap-3">
		<div class="min-w-0 flex-1">
			<h2 class="m-0 text-body font-semibold">Your files</h2>
			<p class="m-0 text-small text-fg-muted">
				{#if isolation.on}
					Workspaces run as <span class="font-mono">{isolation.account}</span>, a hidden account of their own: Windows keeps them out of your files. They use their own folder and the folders below, nothing else.
				{:else}
					Workspaces run as you: an agent can read and change any of your files, such as Documents, browser data and keys.
				{/if}
			</p>
		</div>
		{#if busy}
			<Status label={task!.label} tone="info" spin />
		{:else if isolation.on}
			<Status label="Kept out" tone="ok" />
		{:else if !confirming}
			<Button variant="primary" size="sm" onclick={() => (confirming = true)}>Keep workspaces out of my files</Button>
		{/if}
	</div>

	{#if confirming && !isolation.on && !busy}
		<Banner tone="info">
			Yard makes a hidden Windows account that only runs your workspaces. It never appears on the sign-in screen, and its password stays with Yard. Windows asks for administrator rights once, then Yard restarts. Programs still open on your screen, with your GPU.
			{#snippet action()}<span class="flex gap-2"><Button size="sm" variant="primary" onclick={() => ((confirming = false), onisolation(true))}>Continue</Button><Button size="sm" variant="ghost" onclick={() => (confirming = false)}>Cancel</Button></span>{/snippet}
		</Banner>
	{/if}

	{#if failed}
		<p class="m-0 text-small text-danger-text" data-isolation-failed>Not changed: {failed}</p>
	{/if}

	{#if isolation.on}
		<div class="flex flex-col gap-2" data-shared-folders>
			<h3 class="m-0 text-small font-semibold">Folders workspaces may use</h3>
			{#each isolation.shared as f, i (i)}
				<div class="flex flex-wrap items-center gap-3 border-t border-line pt-2">
					<span class="min-w-0 flex-1 font-mono text-small break-all">{f.path}</span>
					<span class="text-small text-fg-muted">{f.write ? "read and change" : "read only"}</span>
					<Button variant="ghost" size="sm" disabled={busy} onclick={() => onfolder(f.path, false, false)}>Remove</Button>
				</div>
			{:else}
				<p class="m-0 text-small text-fg-muted">None: workspaces only see their own folder.</p>
			{/each}
			<form class="flex flex-wrap items-end gap-2 border-t border-line pt-3" onsubmit={(e) => { e.preventDefault(); onfolder(path.trim(), true, write); path = ""; write = false; }}>
				<TextField label="Folder" value={path} oninput={(v: string) => (path = v)} placeholder="C:\Users\you\Documents\my-game\assets" class="min-w-0 flex-1" />
				<span class="flex items-center gap-2 pb-2 text-small"><Checkbox checked={write} label="May change files" onchange={(v: boolean) => (write = v)} /><span aria-hidden="true">May change files</span></span>
				<Button type="submit" disabled={!path.trim() || busy}>Allow</Button>
			</form>
		</div>
		<div>
			<Button variant="ghost" size="sm" disabled={busy} onclick={() => onisolation(false)}>Let workspaces run as me again</Button>
		</div>
	{/if}
</section>
