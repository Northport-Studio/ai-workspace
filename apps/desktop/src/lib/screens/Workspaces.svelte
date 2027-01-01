<script lang="ts">
	/**
	 * Workspaces: every workspace on this computer by name, and, while each runs as an account of its own (Settings →
	 * Your files), the folders outside it that it may use, chosen workspace by workspace.
	 */
	import { Button, Checkbox, PageHeader, Status, TextField } from "@yard/shared/ui";
	import type { DesktopState } from "@yard/shared/desktop";

	interface Props {
		desk: DesktopState;
		oncreate: (org: string, name: string) => void;
		onfolder: (workspace: string, path: string, allow: boolean, write: boolean) => void;
		onsettings: () => void;
	}
	let { desk, oncreate, onfolder, onsettings }: Props = $props();

	const r = $derived(desk.runner);
	const iso = $derived(desk.isolation);
	const busy = $derived(desk.task?.kind === "isolation" && desk.task.running);
	const wsName = (id: string) => desk.workspaceNames?.[id] ?? id;
	const orgName = (id: string) => desk.account?.orgs.find((o) => o.id === id || o.slug === id)?.name ?? (id === "default" ? (desk.account?.orgs[0]?.name ?? "") : id);
	const foldersOf = (id: string) => (iso?.shared ?? []).filter((f) => f.workspace === id || !f.workspace);

	let creating = $state(false);
	let newName = $state("");
	let open = $state<string | null>(null);
	let path = $state("");
	let write = $state(false);
</script>

<section class="flex flex-col gap-6" data-screen="workspaces">
	<PageHeader title="Projects on this machine" description="The projects whose workspaces run on this computer, and what each may reach on it.">
		{#snippet action()}
			<Button variant="primary" disabled={!r?.connected} onclick={() => (creating = true)}>New workspace</Button>
		{/snippet}
	</PageHeader>

	{#if creating}
		<form class="flex flex-wrap items-end gap-2 rounded-xl border border-line bg-(--panel) p-4" onsubmit={(e) => { e.preventDefault(); oncreate(desk.account?.orgs[0]?.slug ?? "", newName); creating = false; newName = ""; }}>
			<TextField label="Name" value={newName} oninput={(v: string) => (newName = v)} placeholder="Asset library" class="min-w-0 flex-1" />
			<Button type="submit" variant="primary" disabled={!newName.trim()}>Create and open</Button>
			<Button variant="ghost" onclick={() => (creating = false)}>Cancel</Button>
		</form>
	{/if}

	{#if r?.workspaces.length}
		<div class="rounded-xl border border-line bg-(--panel)">
			{#each r.workspaces as w, i (i)}
				{@const folders = foldersOf(w.id)}
				<div class="flex flex-col {i ? 'border-t border-line' : ''}" data-workspace={w.id}>
					<div class="flex flex-wrap items-center gap-3 px-4 py-3">
						<div class="min-w-0 flex-1">
							<p class="m-0 truncate font-semibold">{wsName(w.id)}</p>
							<p class="m-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{orgName(w.org)} · <span class="font-mono">{w.id}</span></p>
						</div>
						{#if r.control.paused}<Status label="Paused" tone="warn" />{:else if w.busy.includes("turn")}<Status label="Agent working" tone="ok" />{:else}<Status label="Idle" tone="neutral" />{/if}
						{#if iso}
							<Button variant="ghost" size="sm" onclick={() => ((open = open === w.id ? null : w.id), (path = ""), (write = false))}>
								Folders{iso.on && folders.length ? ` (${folders.length})` : ""}
							</Button>
						{/if}
					</div>

					{#if iso && open === w.id}
						<div class="flex flex-col gap-2 border-t border-line bg-bg-subtle px-4 py-3" data-workspace-folders>
							{#if !iso.on}
								<p class="m-0 text-(length:--text-sm)/(--lh)">Workspaces run as you, so this one can reach all your files. To choose folders per workspace, keep workspaces out of your files first.</p>
								<div><Button size="sm" onclick={onsettings}>Open Settings → Your files</Button></div>
							{:else}
								<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{wsName(w.id)} runs as an account of its own. Besides its own folder, it may use only these:</p>
								{#each folders as f, j (j)}
									<div class="flex flex-wrap items-center gap-3 rounded-lg bg-(--panel) px-3 py-2">
										<span class="min-w-0 flex-1 font-mono text-(length:--text-sm)/(--lh) break-all">{f.path}</span>
										<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{f.write ? "read and change" : "read only"}{f.workspace ? "" : " · every workspace"}</span>
										{#if f.workspace}<Button variant="ghost" size="sm" disabled={busy} onclick={() => onfolder(w.id, f.path, false, false)}>Remove</Button>{/if}
									</div>
								{:else}
									<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">None yet.</p>
								{/each}
								<form class="flex flex-wrap items-end gap-2 pt-1" onsubmit={(e) => { e.preventDefault(); onfolder(w.id, path.trim(), true, write); path = ""; write = false; }}>
									<TextField label="Folder" value={path} oninput={(v: string) => (path = v)} placeholder="C:\Users\you\Documents\my-game\assets" class="min-w-0 flex-1" />
									<span class="flex items-center gap-2 pb-2 text-(length:--text-sm)/(--lh)"><Checkbox checked={write} label="May change files" onchange={(v: boolean) => (write = v)} /><span aria-hidden="true">May change files</span></span>
									<Button type="submit" disabled={!path.trim() || busy}>Allow</Button>
								</form>
							{/if}
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{:else}
		<p class="m-0 rounded-xl border border-dashed border-line px-4 py-6 text-center text-(length:--text-sm)/(--lh) text-(--text-2)">{r ? "No workspace runs here yet. Create one, or move one here from its settings in Yard." : "Start Yard on this computer to see its workspaces."}</p>
	{/if}
</section>
