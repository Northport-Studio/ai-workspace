<script lang="ts">
	/*
	 * Sources and rules (plan W33): where the Inbox's threads come from (mail addresses and hooks), the rules that file
	 * them as they arrive (tested on threads already in the inbox before saving) and the folders they file into.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, Icon, IconButton, RuleEditor, RuleRow, TextField, Toggle } from "@yard/shared/ui";
	import Select from "@yard/shared/ui/controls/Select.svelte";
	import type { InboxSource } from "@yard/shared/contract";
	import { InboxSystem } from "#lib/inbox/inbox.svelte.ts";
	import { rowTime, SOURCE_LABEL } from "#lib/inbox/inbox-model.ts";
	import { RulesSystem, thenText, whenText } from "#lib/inbox/rules.svelte.ts";
	import { SOURCE_KINDS, SourcesSystem, sourceAddress } from "#lib/inbox/sources.svelte.ts";
	import { getShellState, hueOf } from "#lib/shell/shell.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const shell = getShellState();
	const orgs = getOrgState();
	const notify = (text: string, tone?: "default" | "error") => void toasts.show(text, tone);
	const org = () => shell?.org ?? null;

	const sources = new SourcesSystem({ org, notify });
	const rules = new RulesSystem({ org, notify });
	const folders = new InboxSystem({
		org,
		me: () => (auth.user ? { id: auth.user.id, name: auth.user.name || auth.user.email } : null),
		projects: () => (shell?.projects ?? []).map((p) => ({ id: p.id, key: p.key ?? null, name: p.name, hue: hueOf(p.colour) ?? 0 })),
		people: () => orgs.members.map((m) => ({ id: m.userId, name: m.name })),
		goto: (href) => void goto(href),
		notify: (text, tone) => notify(text, tone),
	});

	$effect(() => {
		if (!shell?.org?.id) return;
		untrack(() => {
			void sources.load();
			void rules.load();
			void folders.loadFolders();
		});
	});

	const slug = $derived(page.params.org ?? "");
	const folderOptions = $derived([{ value: "", label: "No folder" }, ...folders.folders.map((f) => ({ value: f.id, label: f.name }))]);
	const projectOptions = $derived([{ value: "", label: "No project" }, ...(shell?.projects ?? []).map((p) => ({ value: p.id, label: p.name }))]);
	const peopleOptions = $derived([{ value: "", label: "No one" }, ...orgs.members.map((m) => ({ value: m.userId, label: m.name }))]);
	const sourceOptions = $derived([{ value: "", label: "Any source" }, ...Object.entries(SOURCE_LABEL).map(([value, label]) => ({ value, label }))]);
	const names = {
		folder: (id: string) => folders.folders.find((f) => f.id === id)?.name,
		project: (id: string) => shell?.projects.find((p) => p.id === id)?.name,
		person: (id: string) => orgs.members.find((m) => m.userId === id)?.name,
	};
	const preview = $derived(rules.preview ? { scanned: rules.preview.scanned, rows: rules.preview.matches.map((m) => ({ id: m.threadId, subject: m.subject, from: m.from, time: rowTime(m.lastActivityAt) })) } : null);

	// ui-state: the add-a-source form's fields before they are sent
	let sourceKind = $state<InboxSource["kind"]>("mail");
	// ui-state: as above
	let sourceName = $state("");
	// ui-state: as above
	let sourceAddressText = $state("");
	// ui-state: the new folder's name before it is made
	let folderName = $state("");
	// ui-state: the folder being renamed and its new name
	let renaming = $state<{ id: string; name: string } | null>(null);

	async function addSource() {
		const ok = await sources.add({ kind: sourceKind, name: sourceName, address: sourceKind === "mail" && sourceAddressText.trim() ? sourceAddressText.trim() : undefined });
		if (ok) {
			sourceName = "";
			sourceAddressText = "";
		}
	}
	async function addFolder() {
		if (await folders.addFolder(folderName)) folderName = "";
	}
	async function rename() {
		if (!renaming) return;
		const { id, name } = renaming;
		renaming = null;
		if (name.trim()) await folders.renameFolder(id, name.trim());
	}
	const kindOf = (k: InboxSource["kind"]) => SOURCE_KINDS.find((x) => x.value === k) ?? SOURCE_KINDS[0]!;
</script>

<svelte:head><title>Sources and rules · Inbox</title></svelte:head>

<div class="rules-page" data-inbox-rules>
	<div class="p-settings">
		<header class="p-hstack">
			<IconButton label="Back to Inbox" onclick={() => void goto(`/${slug}/inbox`)}><Icon name="arrow-left" class="p-i" /></IconButton>
			<h1 class="p-h2">Sources and rules</h1>
		</header>

		<section class="p-setgroup" data-sources>
			<div class="p-setgroup-head"><h2>Sources</h2><span class="p-c3">Where threads come from</span></div>
			<div class="p-setgroup-body">
				{#each sources.sources as s (s.id)}
					{@const kind = kindOf(s.kind)}
					<div class="p-setting" data-source={s.id}>
						<div class="p-setting-text">
							<div class="p-setting-label"><Icon name={kind.icon} class="p-i sm" />{s.name}</div>
							<div class="p-setting-desc">{sourceAddress(s, sources.domain) ?? kind.label}</div>
							{#if sources.revealed?.id === s.id}
								<div class="p-setting-desc" data-hook-url>Hook address, shown once: <code>{sources.revealed.url}</code></div>
							{/if}
						</div>
						<div class="p-setting-ctl">
							{#if s.kind !== "mail"}<Button variant="ghost" size="sm" onclick={() => void sources.rotate(s.id)}>New address</Button>{/if}
							<Toggle checked={s.enabled} label={`${s.name} on`} onchange={(on) => void sources.toggle(s.id, on)} />
							<IconButton label={`Delete ${s.name}`} onclick={() => void sources.remove(s.id)}><Icon name="trash-2" class="p-i" /></IconButton>
						</div>
					</div>
				{:else}
					<div class="p-setting wide"><div class="p-setting-desc">{sources.loaded ? (sources.error ?? "No sources yet. Mentions, reviews and agents' questions come in on their own.") : "Loading…"}</div></div>
				{/each}
				<div class="p-setting wide" data-add-source>
					<div class="p-setting-ctl add">
						<Select value={sourceKind} options={SOURCE_KINDS.map((k) => ({ value: k.value, label: k.label }))} size="sm" label="Kind" hideLabel onchange={(v) => (sourceKind = v as InboxSource["kind"])} />
						<TextField value={sourceName} size="sm" placeholder="Name" ariaLabel="Source name" oninput={(v) => (sourceName = v)} onenter={() => void addSource()} />
						{#if sourceKind === "mail"}
							<TextField value={sourceAddressText} size="sm" placeholder={sources.domain ? `support → support@${sources.domain}` : "Address"} ariaLabel="Address" oninput={(v) => (sourceAddressText = v)} onenter={() => void addSource()} />
						{/if}
						<Button size="sm" icon="plus" loading={sources.busy} disabled={!sourceName.trim()} onclick={() => void addSource()}>Add source</Button>
					</div>
				</div>
			</div>
		</section>

		<section class="p-setgroup" data-rules>
			<div class="p-setgroup-head">
				<h2>Rules</h2>
				<span class="p-c3">Run top to bottom on each new thread</span>
				<span class="p-ml-auto"></span>
				<Button size="sm" icon="plus" onclick={() => rules.edit("new")} data-add-rule>New rule</Button>
			</div>
			<div class="p-setgroup-body p-list">
				{#if rules.editing === "new"}
					<RuleEditor draft={rules.draft} folders={folderOptions} projects={projectOptions} people={peopleOptions} sources={sourceOptions} {preview} testing={rules.testing} saving={rules.saving} error={rules.draftError} onchange={(d) => rules.change(d)} ontest={() => void rules.test()} onsave={() => void rules.save()} oncancel={() => rules.edit(null)} />
				{/if}
				{#each rules.rules as r, i (r.id)}
					<RuleRow id={r.id} name={r.name || "Untitled rule"} when={whenText(r)} then={thenText(r, names)} enabled={r.enabled} first={i === 0} last={i === rules.rules.length - 1} editing={rules.editing === r.id} ontoggle={(on) => void rules.toggle(r.id, on)} onedit={() => rules.edit(rules.editing === r.id ? null : r.id)} onremove={() => void rules.remove(r.id)} onmove={(by) => void rules.move(r.id, by)} />
					{#if rules.editing === r.id}
						<RuleEditor draft={rules.draft} saved folders={folderOptions} projects={projectOptions} people={peopleOptions} sources={sourceOptions} {preview} testing={rules.testing} saving={rules.saving} error={rules.draftError} onchange={(d) => rules.change(d)} ontest={() => void rules.test()} onsave={() => void rules.save()} oncancel={() => rules.edit(null)} />
					{/if}
				{:else}
					{#if rules.editing !== "new"}
						<div class="p-setting wide"><div class="p-setting-desc">{rules.loaded ? (rules.error ?? "No rules yet. A rule files threads as they arrive: from a domain into a folder, say.") : "Loading…"}</div></div>
					{/if}
				{/each}
			</div>
		</section>

		<section class="p-setgroup" data-folders>
			<div class="p-setgroup-head"><h2>Folders</h2><span class="p-c3">Rules and Move to folder file threads here</span></div>
			<div class="p-setgroup-body">
				{#each folders.folders as f, i (f.id)}
					<div class="p-setting" data-folder={f.id}>
						<div class="p-setting-text">
							{#if renaming?.id === f.id}
								<TextField value={renaming.name} size="sm" ariaLabel="Folder name" autofocus oninput={(v) => renaming && (renaming = { ...renaming, name: v })} onenter={() => void rename()} onkeydown={(e) => e.key === "Escape" && (renaming = null)} />
							{:else}
								<div class="p-setting-label"><Icon name="folder" class="p-i sm" />{f.name}</div>
								<div class="p-setting-desc">{f.shared ? "Shared with the org" : "Yours"}</div>
							{/if}
						</div>
						<div class="p-setting-ctl">
							{#if renaming?.id === f.id}
								<Button size="sm" onclick={() => void rename()}>Save</Button>
							{:else}
								<IconButton label="Move up" disabled={i === 0} onclick={() => void folders.moveFolder(f.id, -1)}><Icon name="arrow-up" class="p-i" /></IconButton>
								<IconButton label="Move down" disabled={i === folders.folders.length - 1} onclick={() => void folders.moveFolder(f.id, 1)}><Icon name="arrow-down" class="p-i" /></IconButton>
								<IconButton label={`Rename ${f.name}`} onclick={() => (renaming = { id: f.id, name: f.name })}><Icon name="pencil" class="p-i" /></IconButton>
								<IconButton label={`Delete ${f.name}`} onclick={() => void folders.removeFolder(f.id)}><Icon name="trash-2" class="p-i" /></IconButton>
							{/if}
						</div>
					</div>
				{:else}
					<div class="p-setting wide"><div class="p-setting-desc">No folders yet.</div></div>
				{/each}
				<div class="p-setting wide" data-add-folder>
					<div class="p-setting-ctl add">
						<TextField value={folderName} size="sm" placeholder="New folder" ariaLabel="New folder name" oninput={(v) => (folderName = v)} onenter={() => void addFolder()} />
						<Button size="sm" icon="folder-plus" disabled={!folderName.trim()} onclick={() => void addFolder()}>Add folder</Button>
					</div>
				</div>
			</div>
		</section>
	</div>
</div>

<style>
	.rules-page {
		height: 100%;
		overflow: auto;
	}
	.rules-page .p-settings {
		max-width: 880px;
		margin: 0 auto;
	}
	.add {
		justify-content: flex-start;
		flex-wrap: wrap;
	}
</style>
