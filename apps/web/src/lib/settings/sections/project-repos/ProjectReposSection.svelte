<script lang="ts">
	/*
	 * Project → Repos: the project's repos (Main repo, Fork of, how agents push, who can edit, a ⋯ per row), adding a
	 * public one by URL, edit access (the project default, per-repo overrides, requests for access), what else can be
	 * added, and how new work checks the repos out. Stateless: the system is `./project-repos.svelte.ts`.
	 */
	import { onMount } from "svelte";
	import { Alert, Badge, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Icon, IconButton, Menu, MenuDivider, MenuItem, Modal, RadioGroup, Select, Skeleton, Switch, TextField } from "@yard/shared/ui";
	import { cloneDetail, repoChoice } from "#lib/code/repo-choice.ts";
	import { openConnectRepos } from "#lib/repos/connect.ts";
	import type { SectionContext } from "../../registry.ts";
	import { PUBLIC_MODES, needsOwnAccess, whoCanEdit, type ProjectReposSystem, type WorkspaceRepo } from "./project-repos.svelte.ts";

	interface Props {
		system: ProjectReposSystem;
		ctx: SectionContext;
	}

	let { system, ctx }: Props = $props();

	$effect(() => system.useProject(ctx.project));
	onMount(() => system.dispose);

	const list = $derived(system.list);
	const name = $derived(system.project?.name ?? "the project");
	const me = $derived(system.me);
	let menu = $state.raw<{ id: string; anchor: HTMLElement } | null>(null); // ui-state: the row menu that is open
	let addMenu = $state.raw<HTMLElement | null>(null); // ui-state: the Add repo menu's button
	let publicField = $state<HTMLElement | null>(null); // ui-state: the public repo form, to scroll to
	const menuEntry = $derived(menu ? system.repos.find((e) => e.repo.id === menu!.id) : undefined);
	const overridden = $derived(system.repos.filter((e) => e.mode !== "read_only" && !e.readOnly && e.editRequiresOwnAccess != null));
	const following = $derived(system.repos.filter((e) => e.mode !== "read_only" && !e.readOnly && e.editRequiresOwnAccess == null));
	const branchOptions = $derived((list?.branching?.branches ?? []).map((b) => ({ value: b, label: b })));
	const connectionOptions = $derived([{ value: "", label: "The person who asks" }, ...system.connections.map((c) => ({ value: c.id, label: `@${c.login}${c.label ? ` · ${c.label}` : ""}` }))]);

	/** Reads the entry before the menu closes: `menuEntry` is derived from `menu`. */
	function fromMenu(act: (entry: WorkspaceRepo) => void) {
		const entry = menuEntry;
		menu = null;
		if (entry) act(entry);
	}
	const editable = (e: WorkspaceRepo) => (e.mode ?? (e.readOnly ? "read_only" : "edit")) === "edit";
	const editIcon = (e: WorkspaceRepo) => (!editable(e) ? (e.mode === "contribute" ? "git-pull-request" : "eye") : needsOwnAccess(e, system.projectDefault) ? "user-lock" : "users");
</script>

<div class="p-settings pr-cols" data-project-section="repositories">
	<div class="pr-col">
		{#if list?.error}<Alert tone="danger" title="Something went wrong" data-settings-error>{list.error}</Alert>{/if}
		<section class="p-setgroup" aria-labelledby="pr-repos">
			<div class="p-setgroup-head">
				<h2 id="pr-repos">Repos in {name}</h2>
				<span class="p-c3">{list?.repos.length ?? 0} · each item gets its own worktree</span>
				{#if system.canEdit}<span class="p-ml-auto"><Button variant="primary" icon="plus" haspopup="menu" onclick={(e: MouseEvent) => (addMenu = e.currentTarget as HTMLElement)}>Add repo</Button></span>{/if}
			</div>
			{#if !list || list.loading}
				<div class="p-setgroup-body" aria-busy="true"><div class="p-setting wide"><Skeleton width={280} /></div><div class="p-setting wide"><Skeleton width={220} /></div></div>
			{:else if list.repos.length === 0}
				<div class="p-setgroup-body"><div class="p-setting wide" data-repositories-empty><span class="p-c3">No repo yet. Add one, and the machine clones it.</span></div></div>
			{:else}
				<div class="pr-scroll">
					<table class="p-table pr-table" data-repositories>
						<thead><tr><th>Repo</th><th class="pr-by">Added with</th><th>Who can edit</th><th aria-label="Options"></th></tr></thead>
						<tbody>
							{#each system.repos as entry (entry.repo.id)}
								{@const choice = repoChoice(entry)}
								{@const detail = cloneDetail(entry)}
								<tr data-repository={entry.repo.fullName}>
									<td>
										<div class="pr-name">
											<Icon name={entry.repo.parent || entry.mode === "contribute" ? "git-fork" : "folder-git-2"} class="p-i" />
											<div class="p-machine-name">
												<span class="pr-line">{entry.repo.fullName.split("/")[1]}{#if entry.isMain}<Badge tone="accent" data-main-repo>Main repo</Badge>{/if}{#if entry.repo.parent}<Badge tone="outline">Fork of {entry.repo.parent}</Badge>{/if}</span>
												<span>{entry.repo.fullName} · {entry.branch || entry.repo.defaultBranch}{#if choice.note} · <span class={choice.tone === "danger" ? "pr-bad" : undefined} title={choice.reason ?? undefined}>{choice.note}</span>{/if}</span>
												{#if choice.reason && choice.tone !== "info"}<span class="pr-wrap" data-repository-reason>{choice.reason}</span>{/if}
												{#if detail.timing}<span data-repository-timing>{detail.timing}{#if detail.stuck}. It may be stuck: Restart clone starts it again.{/if}</span>{/if}
												{#if detail.lastError}<span class="pr-bad pr-wrap" data-repository-last-error>The last attempt failed: {detail.lastError}</span>{/if}
											</div>
											{#if system.canEdit && detail.action}<span data-repository-retry={entry.repo.fullName}><Button variant="secondary" size="sm" loading={list.retrying === entry.repo.id} onclick={() => void list.retry(entry)}>{detail.action}</Button></span>{/if}
										</div>
									</td>
									<td class="pr-by p-c3">{system.connectionText(entry)}</td>
									<td><span class="pr-edit"><Icon name={editIcon(entry)} class="p-i" />{whoCanEdit(entry, system.projectDefault)}</span></td>
									<td>
										<span data-repository-menu={entry.repo.fullName}><IconButton label={`Actions for ${entry.repo.fullName}`} variant="bare" haspopup="menu" expanded={menu?.id === entry.repo.id} onclick={(e: MouseEvent) => (menu = menu?.id === entry.repo.id ? null : { id: entry.repo.id, anchor: e.currentTarget as HTMLElement })}><Icon name="ellipsis" /></IconButton></span>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<div class="p-setgroup-body"><div class="p-setting wide pr-note"><Icon name="info" class="p-i" /><span class="p-c3">Agents push with the connection a repo names, else as the person who asked for the work.</span></div></div>
			{/if}
		</section>

		{#if system.canEdit}
			<section class="p-setgroup" aria-labelledby="pr-public" bind:this={publicField} data-repositories-public>
				<div class="p-setgroup-head"><h2 id="pr-public">Add a public repo</h2><span class="p-c3">Any public GitHub repo, by its URL</span></div>
				<div class="p-setgroup-body">
					<div class="p-setting wide">
						<div class="p-setting-text">
							<span class="p-setting-label">Repo URL</span>
							<div class="pr-url">
								<div class="pr-grow"><TextField ariaLabel="Repo URL" mono placeholder="https://github.com/owner/name" value={system.publicName} error={system.publicError ?? undefined} oninput={(v: string) => ((system.publicName = v), (system.publicError = null))} /></div>
								<Button variant="secondary" disabled={!system.publicValid} loading={system.busy !== null && system.busy.includes("/")} onclick={() => void system.addPublic()}>Add</Button>
							</div>
							<RadioGroup label={`How ${name} uses it`} options={PUBLIC_MODES} value={system.publicMode} onchange={(v) => (system.publicMode = v as "read_only" | "contribute")} />
						</div>
					</div>
				</div>
			</section>
		{/if}
	</div>

	<div class="pr-col">
		<section class="p-setgroup" aria-labelledby="pr-access" data-repositories-access>
			<div class="p-setgroup-head"><h2 id="pr-access">Edit access</h2><span class="p-c3">Who can change code in {name}'s repos</span></div>
			<div class="p-setgroup-body">
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Edit only with own GitHub access</span><div class="p-setting-desc">Project default. Off: every project editor can have agents push, through the connection the repo names.</div></div>
					<div class="p-setting-ctl"><Switch label="Edit only with own GitHub access, project default" checked={system.projectDefault} disabled={!system.isOwner || !system.workspace || system.busy === "default"} onchange={(on: boolean) => void system.setProjectDefault(on)} /></div>
				</div>
				{#each overridden as entry (entry.repo.id)}
					<div class="p-setting" data-repository-override={entry.repo.fullName}>
						<div class="p-setting-text"><span class="p-setting-label">{entry.repo.fullName}</span><div class="p-setting-desc">Set for this repo. <button type="button" class="p-link" disabled={!system.isOwner} onclick={() => void system.setOwnAccess(entry, null)}>Use the project default</button></div></div>
						<div class="p-setting-ctl"><Switch label={`Edit only with own GitHub access on ${entry.repo.fullName}`} checked={entry.editRequiresOwnAccess ?? false} disabled={!system.isOwner || system.busy === entry.repo.id} onchange={(on: boolean) => void system.setOwnAccess(entry, on)} /></div>
					</div>
				{/each}
				{#if following.length}
					<div class="p-setting">
						<div class="p-setting-text"><span class="p-setting-label pr-wrap">{following.map((e) => e.repo.fullName.split("/")[1]).join(", ")}</span><div class="p-setting-desc">Use the project default. Set it per repo from ⋯.</div></div>
						<div class="p-setting-ctl"><span class="p-c3 p-sm">Default · {system.projectDefault ? "on" : "off"}</span></div>
					</div>
				{/if}
				{#each system.openRequests as request (request.id)}
					<div class="p-setting" data-access-request={request.fullName}>
						<div class="p-setting-text"><span class="p-setting-label">{request.user.id === me ? "You" : request.user.name} <Badge tone="neutral"><Icon name="eye" class="p-i xs" />Read only</Badge></span><div class="p-setting-desc">Asked for write access to {request.fullName} on GitHub. Give it there, then mark it given.</div></div>
						<div class="p-setting-ctl">
							{#if system.isOwner}
								<Button size="sm" variant="ghost" disabled={system.busy === request.id} onclick={() => void system.resolveRequest(request, "dismissed")}>Dismiss</Button>
								<Button size="sm" variant="secondary" loading={system.busy === request.id} onclick={() => void system.resolveRequest(request, "granted")}>Mark given</Button>
							{:else if request.user.id === me}
								<Button size="sm" variant="secondary" icon="bell" loading={system.busy === request.id} onclick={() => void system.remind(request)}>Remind</Button>
							{/if}
						</div>
					</div>
				{/each}
			</div>
		</section>

		{#if system.canEdit}
			<section class="p-setgroup" aria-labelledby="pr-avail" data-repositories-add>
				<div class="p-setgroup-head"><h2 id="pr-avail">You can add</h2><span class="p-c3">The org's repos, your linked accounts and the org app</span></div>
				<div class="p-setgroup-body">
					{#if system.manageUrl}
						<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">Yard GitHub app</span><div class="p-setting-desc">Not seeing a repo? Give the app access to it.</div></div><div class="p-setting-ctl"><a class="p-link" href={system.manageUrl} target="_blank" rel="noopener">Change Yard app access on GitHub<Icon name="external-link" class="p-i xs" /></a></div></div>
					{/if}
					{#if !list || list.loading || system.available === null}
						<div class="p-setting wide"><Skeleton width={240} /></div>
					{:else if list.others.length === 0 && system.fromGithub.length === 0}
						<div class="p-setting wide"><span class="p-c3">Every repo you can reach is in {name} already. <button type="button" class="p-link" onclick={() => void openConnectRepos()}>Connect another from GitHub…</button></span></div>
					{:else}
						<div class="pr-boxes">
							{#each list.others as repo (repo.id)}
								<div class="p-machine pr-avail" data-repository-available={repo.fullName}>
									<Icon name="folder-git-2" class="p-i" />
									<div class="p-machine-name"><span>{repo.fullName.split("/")[1]}</span><span>{repo.fullName} · in the org</span></div>
									<Button size="sm" variant="secondary" icon="plus" loading={system.busy === repo.fullName} disabled={system.busy !== null && system.busy !== repo.fullName} onclick={() => void system.addOrgRepo(repo.id, repo.fullName)}>Add</Button>
								</div>
							{/each}
							{#each system.fromGithub as repo (repo.fullName)}
								<div class="p-machine pr-avail" data-repository-available={repo.fullName}>
									<Icon name={repo.private ? "lock" : "folder-git-2"} class="p-i" />
									<div class="p-machine-name"><span>{repo.fullName.split("/")[1]}</span><span>{repo.fullName} · {repo.installation ? "org app" : "your account"}</span></div>
									<Button size="sm" variant="secondary" icon="plus" loading={system.busy === repo.fullName} disabled={system.busy !== null && system.busy !== repo.fullName} onclick={() => void system.addGithubRepo(repo.fullName)}>Add</Button>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			</section>
		{/if}

		<section class="p-setgroup" aria-labelledby="pr-wt" data-repositories-worktrees>
			<div class="p-setgroup-head"><h2 id="pr-wt">Worktrees and agents</h2><span class="p-c3">For every repo in {name}</span></div>
			<div class="p-setgroup-body">
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Default agent</span><div class="p-setting-desc">{system.workspace?.defaultAgent ? `New work starts with ${system.workspace.defaultAgent}.` : "New work starts with the org's default."} Anyone can pick another per run.</div></div>
					<div class="p-setting-ctl"><Button size="sm" variant="ghost" href={`/${ctx.org}/${system.project?.slug ?? ""}/settings/agents`}>Change</Button></div>
				</div>
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Create a worktree when an item starts</span><div class="p-setting-desc">Off: new work uses each repo's own checkout, one at a time.</div></div>
					<div class="p-setting-ctl"><Switch label="Create a worktree when an item starts" checked={system.workspace?.checkoutMode !== "direct"} disabled={!system.canEdit || !system.workspace || system.busy === "checkout"} onchange={(on: boolean) => void system.setWorktrees(on)} /></div>
				</div>
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Delete worktrees when work is done</span><div class="p-setting-desc">Its branch stays on GitHub.</div></div>
					<div class="p-setting-ctl"><Switch label="Delete worktrees when work is done" checked={system.workspace?.deleteWorktreesWhenDone ?? false} disabled={!system.canEdit || !system.workspace || system.busy === "cleanup"} onchange={(on: boolean) => void system.setCleanup(on)} /></div>
				</div>
			</div>
		</section>
	</div>
</div>

{#if addMenu}
	<Menu anchor={addMenu} placement="bottom-end" label="Add repo" onclose={() => (addMenu = null)}>
		<MenuItem icon="folder-git-2" onselect={() => ((addMenu = null), document.querySelector("[data-repositories-add]")?.scrollIntoView({ block: "start" }))}>From the org and your accounts</MenuItem>
		<MenuItem icon="globe" onselect={() => ((addMenu = null), publicField?.scrollIntoView({ block: "start" }), publicField?.querySelector("input")?.focus())}>Public repo by URL…</MenuItem>
		<MenuDivider />
		<MenuItem icon="github" onselect={() => ((addMenu = null), void openConnectRepos())}>Connect from GitHub…</MenuItem>
	</Menu>
{/if}

{#if menu && menuEntry && list}
	{@const entry = menuEntry}
	<Menu anchor={menu.anchor} placement="bottom-end" label={`Actions for ${entry.repo.fullName}`} onclose={() => (menu = null)} data={{ "data-repository-menu-open": entry.repo.fullName }}>
		{#if system.canEdit && !entry.isMain}<MenuItem icon="star" onselect={() => fromMenu((e) => void system.makeMain(e))}>Make main repo</MenuItem>{/if}
		{#if system.isOwner && editable(entry)}<MenuItem icon="user-lock" onselect={() => fromMenu((e) => void system.setOwnAccess(e, !needsOwnAccess(e, system.projectDefault)))}>{needsOwnAccess(entry, system.projectDefault) ? "Let every project editor edit" : "Edit only with own GitHub access"}</MenuItem>{/if}
		{#if system.canEdit && entry.mode !== "contribute"}<MenuItem icon="eye" onselect={() => fromMenu((e) => void system.setReadOnly(e, editable(e)))}>{editable(entry) ? "Make read only" : "Allow edits"}</MenuItem>{/if}
		{#if editable(entry) && !system.isOwner && needsOwnAccess(entry, system.projectDefault) && !system.myRequest(entry, me)}<MenuItem icon="bell" onselect={() => fromMenu((e) => void system.askAccess(e))}>Ask for access…</MenuItem>{/if}
		<MenuDivider />
		<MenuItem icon="folder-open" onselect={() => fromMenu(() => window.location.assign(system.filesHref))}>Show in Files</MenuItem>
		<MenuItem icon="github" onselect={() => fromMenu((e) => window.open(`https://github.com/${e.repo.fullName}`, "_blank", "noopener"))}>Open on GitHub</MenuItem>
		{#if system.canEdit}
			<MenuItem icon="git-branch" onselect={() => fromMenu((e) => void list.askBranch(e))}>Change branch…</MenuItem>
			{#if editable(entry)}<MenuItem icon="plug" onselect={() => fromMenu((e) => (system.choosingConnection = e))}>Change connection…</MenuItem>{/if}
			<MenuDivider />
			<span class="pr-contents" data-repository-remove>
				<MenuItem icon="trash-2" tone="danger" onselect={() => fromMenu((e) => (list.removing = { entry: e, busy: false }))}>Remove from project…</MenuItem>
			</span>
		{/if}
	</Menu>
{/if}

{#if list?.branching}
	{@const asked = list.branching}
	<Modal width={440} label="Change branch" onclose={() => !asked.busy && (list.branching = null)} data-dialog="repository-branch">
		<DialogHeader title="Change branch" description={`The branch ${asked.entry.repo.fullName} is read at in ${name}. New work starts from it.`} />
		<DialogBody>
			{#if asked.branches === null}<Skeleton width={240} />{:else}<Select value={asked.picked} options={branchOptions} full label="Branch" onchange={(v: string) => list.branching && (list.branching = { ...list.branching, picked: v })} />{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" size="md" disabled={asked.busy} onclick={() => (list.branching = null)}>Cancel</Button>
			<Button variant="primary" size="md" loading={asked.busy} disabled={asked.branches === null || asked.picked === (asked.entry.branch || asked.entry.repo.defaultBranch)} onclick={() => void list.confirmBranch()}>Change branch</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if system.choosingConnection}
	{@const entry = system.choosingConnection}
	<Modal width={440} label="Change connection" onclose={() => (system.choosingConnection = null)} data-dialog="repository-connection">
		<DialogHeader title="Change connection" description={`The GitHub account agents push to ${entry.repo.fullName} as. Only your own accounts are offered.`} />
		<DialogBody>
			<Select value={entry.connectionId ?? ""} options={connectionOptions} full label="Push as" disabled={system.busy !== null} onchange={(v: string) => void system.setConnection(entry, v || null)} />
		</DialogBody>
		<DialogFooter><Button variant="secondary" size="md" onclick={() => (system.choosingConnection = null)}>Done</Button></DialogFooter>
	</Modal>
{/if}

{#if list?.removing}
	<ConfirmDialog
		tone="danger"
		title={`Remove ${list.removing.entry.repo.fullName}?`}
		body="The project's copy goes; its blocks stay on the canvases. It can be added again later. Refused while work runs in it."
		confirmLabel="Remove"
		busy={list.removing.busy}
		onconfirm={() => void list.confirmRemove()}
		oncancel={() => list && (list.removing = null)}
		data-dialog="repository-remove"
	/>
{/if}

<style>
	.pr-cols {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0 24px;
	}
	@media (min-width: 1280px) {
		.pr-cols {
			grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
			align-items: start;
		}
	}
	.pr-col {
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.pr-scroll {
		overflow-x: auto;
	}
	.pr-table td {
		vertical-align: middle;
	}
	.pr-name {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.pr-name .p-machine-name {
		min-width: 0;
		flex: 1;
	}
	.pr-line {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
	}
	.pr-wrap {
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.pr-bad {
		color: var(--danger-text);
	}
	.pr-edit {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		white-space: nowrap;
	}
	.pr-note {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.pr-url {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		margin: 6px 0 10px;
	}
	.pr-grow {
		flex: 1;
		min-width: 0;
	}
	.pr-boxes {
		display: flex;
		flex-direction: column;
	}
	.pr-avail {
		display: grid;
		grid-template-columns: 20px minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
	}
	.pr-contents {
		display: contents;
	}
	@media (max-width: 640px) {
		.pr-by {
			display: none;
		}
		.pr-edit {
			white-space: normal;
		}
	}
</style>
