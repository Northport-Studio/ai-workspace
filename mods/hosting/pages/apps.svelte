<script lang="ts">
	/*
	 * Apps: what the workspace's repositories run on its runner, each under the runner's domain. The workspace's own
	 * apps per repository, the domain their addresses are under, and the previews of its open projects.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { AppEnvList, AppRow, Banner, Button, Checkbox, ConfirmDialog, DeviceLinkDialog, DialogBody, DialogFooter, DialogHeader, DomainOptionRow, EmptyState, EnvEditor, EnvironmentRow, Icon, IconButton, LogView, Menu, MenuItem, Modal, Select, Spinner, TextField, WindowHeader } from "@yard/shared/ui";
	import { AppsPage, appRunsFrom, appsLead, appSummary } from "../lib/apps-page.svelte.ts";
	import { hasDeviceLinks } from "@yard/web/lib/apps/device-links.svelte.ts";
	import ConfigDialog from "@yard/web/lib/apps/ConfigDialog.svelte";
	import { runnerSettingsUrl } from "@yard/web/lib/runners/settings-param.ts";
	import Terminal from "@yard/web/lib/terminal/Terminal.svelte";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => untrack(() => session.setView("apps")));

	// svelte-ignore state_referenced_locally
	const apps = new AppsPage(session);
	$effect(() => {
		void workspace.id;
		return untrack(() => apps.start());
	});

	const AUTOMATIC = "__auto__";
	const settings = $derived(apps.settings);
	const hostedOn = $derived(apps.hostedOn);
	const runnerOptions = $derived([
		{ value: AUTOMATIC, label: !settings?.runnerId && hostedOn ? `${hostedOn.name}, chosen for you` : "Chosen for you", hint: "This workspace's computer if it hosts, else one of the organization's" },
		...(settings?.runners ?? []).map((runner) => ({ value: runner.id, label: runner.kind === "official" ? `${runner.name} (official)` : runner.name, hint: runner.online ? "Online" : "Offline" })),
	]);
	const VISIBILITY = [
		{ value: "team", label: "Team sign-in" },
		{ value: "public", label: "Anyone with the link" },
	];
	const appRefs = $derived(apps.apps.map((app) => ({ repo: app.repo, name: app.name })));
	const proxied = $derived(apps.proxied);
	const logsApp = $derived(apps.logsOf ? apps.find(apps.logsOf) : undefined);

	/** The runner's own settings open over this page (`?runner=<id>`); without a runner that hosts, the list of runners. */
	function openRunnerSettings() {
		void goto(hostedOn ? runnerSettingsUrl(page.url.href, hostedOn.id, "hosting") : `/${page.params.org}/runners`);
	}

	// A repository's own menu: one at a time. With one repository it is the page header's, as the lead names it.
	let repoMenu = $state<{ repo: string; anchor: HTMLElement } | null>(null);
	const toggleRepoMenu = (repo: string, event: MouseEvent) => (repoMenu = repoMenu?.repo === repo ? null : { repo, anchor: event.currentTarget as HTMLElement });
	const onlyGroup = $derived(apps.groups.length === 1 ? apps.groups[0]! : null);
	const lead = $derived(
		apps.groups.length
			? appsLead(
					apps.groups.map((group) => ({ slug: group.repo, base: apps.environments.repos.find((repo) => repo.slug === group.repo)?.base })),
					hostedOn?.name ?? null,
				)
			: "Run what a repository contains on your computer. Every app gets a name under the computer's domain, so there is no DNS to set up per app.",
	);

	// The workspace's environments: its apps again, from a branch per repository, with no project.
	const envs = $derived(apps.environments);
	let envMenu = $state<{ id: string; anchor: HTMLElement } | null>(null);
	/** Runs a command of an environment's menu: the environment is taken before the menu closes, which drops it. */
	function envCommand<T>(env: T, run: (target: T) => void): void {
		envMenu = null;
		run(env);
	}
	const envLogsApp = $derived(envs.logsOf ? envs.apps.find((a) => a.repo === envs.logsOf!.repo && a.name === envs.logsOf!.name) : undefined);
</script>

<svelte:head><title>Apps · {workspace.name} · Yard</title></svelte:head>

{#snippet hosted(first: boolean)}
	{#if first && apps.canEdit && settings && settings.runners.length > 0}
		<span class="flex-none text-small text-fg-muted">Hosted on</span>
		<span class="flex-none" data-apps-runner-select><Select size="sm" label="Runs on" hideLabel disabled={apps.saving === "runner"} value={settings.runnerId ?? AUTOMATIC} options={runnerOptions} onchange={(value) => void apps.setRunner(value === AUTOMATIC ? null : value)} /></span>
	{:else if hostedOn}
		<span class="flex-none text-small text-fg-muted" data-apps-hosted-on={hostedOn.name}>Hosted on {hostedOn.name}</span>
	{/if}
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="apps" data-apps-loaded={apps.loaded} data-apps-count={apps.apps.length}>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="flex w-full max-w-[1064px] flex-col gap-4 px-6 pb-24 pt-8 max-sm:px-4 max-sm:pt-4">
			<div class="flex min-h-11 flex-wrap items-center gap-2" data-page-header="page">
				<h1 class="m-0 min-w-0 flex-1 text-h1 font-bold text-fg max-sm:text-h2">Apps</h1>
				{#if apps.canEdit && onlyGroup}
					<IconButton label="More for {onlyGroup.repo}" variant="outline" haspopup="menu" expanded={repoMenu?.repo === onlyGroup.repo} onclick={(event) => toggleRepoMenu(onlyGroup.repo, event)}><Icon name="ellipsis" size={16} /></IconButton>
				{/if}
				{#if apps.canEdit}
					<span class="flex flex-none" data-add-app><Button variant="primary" disabled={apps.repos.length === 0} title={apps.repos.length === 0 ? "Add a repository to the workspace first." : undefined} onclick={() => apps.add()}><Icon name="plus" size={16} class="flex-none" />Add app</Button></span>
				{/if}
			</div>
			<p class="m-0 max-w-[72ch] text-body text-fg-muted" data-apps-lead>{lead}</p>

			{#if apps.error && !apps.data}
				<Banner tone="red">
					{apps.error}
					{#snippet action()}<Button variant="secondary" size="sm" onclick={() => void apps.load()}>Try again</Button>{/snippet}
				</Banner>
			{:else if !apps.loaded}
				<div class="flex items-center gap-2 text-body text-fg-muted"><Spinner />Reading the apps</div>
			{:else}
				{#if apps.blocked}
					<div data-apps-blocked>
						<Banner tone="amber">
							{apps.blocked}
							{#snippet action()}<Button variant="secondary" size="sm" onclick={openRunnerSettings}>Open computer settings</Button>{/snippet}
						</Banner>
					</div>
				{/if}

				{#each apps.groups as group (group.repo)}
					<section class="flex flex-col" data-apps-repo={group.repo} aria-label={onlyGroup ? `Apps of ${group.title}` : undefined}>
						{#if !onlyGroup}
							<div class="flex min-h-9 flex-wrap items-center gap-2 pb-2">
								<h2 class="m-0 min-w-0 flex-1 truncate text-body font-bold">{group.title}</h2>
								{#if apps.canEdit}
									<IconButton label="More for {group.repo}" variant="outline" haspopup="menu" expanded={repoMenu?.repo === group.repo} onclick={(event) => toggleRepoMenu(group.repo, event)}><Icon name="ellipsis" size={16} /></IconButton>
								{/if}
							</div>
						{/if}
						<div class="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
							{#each group.apps as app (`${app.repo}/${app.name}`)}
								{@const ref = { repo: app.repo, name: app.name }}
								<AppRow
									layout="line"
									name={app.name}
									repo={app.repo}
									kind={app.spec.kind}
									summary={appSummary(app)}
									detail={appRunsFrom(app) || " "}
									internal={app.spec.kind === "database" || !app.spec.ports.some((port) => port.public && port.protocol !== "tcp")}
									state={app.instance?.state ?? null}
									error={app.instance?.error}
									urls={apps.urls(app)}
									source={app.source}
									missing={app.missing}
									envIssues={app.envIssues}
									onenv={() => apps.edit(app, "env")}
									blocked={!!apps.blocked}
									readOnly={!apps.canEdit}
									busy={apps.busy.get(`${app.repo}/${app.name}`) ?? null}
									onstart={() => void apps.startApp(ref)}
									onstop={() => void apps.stopApp(ref)}
									onrestart={() => void apps.restartApp(ref)}
									hostRename={app.hostRename}
									onrename={() => void apps.renameApp(ref)}
									onrotatelink={() => void apps.rotateLink(ref)}
									ondevice={hasDeviceLinks(app) ? () => apps.devices.show(ref) : undefined}
									linkWarning={app.linkWarning}
									onlogs={() => apps.openLogs(ref)}
									onterminal={app.spec.kind === "database" ? undefined : () => apps.openTerminal(ref)}
									onreset={() => apps.askReset(ref)}
									onedit={() => apps.edit(app)}
									onremove={() => (apps.removing = app)}
								/>
							{/each}
						</div>
					</section>
				{:else}
					<section class="flex flex-col" data-apps-empty>
						<div class="flex min-h-9 flex-wrap items-center gap-2 pb-2">
							<h2 class="m-0 min-w-0 flex-1 truncate text-body font-bold">Apps of this workspace</h2>
						</div>
						<EmptyState size="page" title="No apps yet">
							An app is one thing a repository runs: a web front end, an API, a worker, a database. It runs from the workspace's copy of the repository, on its base branch, and every project can start a preview of it from its own branch.
							{#snippet action()}
								{#if apps.canEdit && apps.repos.length}
									<div class="flex flex-wrap gap-2"><Button variant="secondary" size="sm" loading={apps.asking} onclick={() => void apps.setUpWithAgent()}>Set up with the agent</Button></div>
								{:else if apps.repos.length === 0}
									<span class="text-small">This workspace has no repositories yet. Add one under Repositories in the sidebar.</span>
								{/if}
							{/snippet}
						</EmptyState>
					</section>
				{/each}

				{#if apps.data?.hidden.length}
					<div class="flex flex-wrap items-center gap-2 text-small text-fg-muted" data-apps-hidden>
						<span>Hidden in this workspace:</span>
						{#each apps.data.hidden as hidden (`${hidden.repo}/${hidden.name}`)}
							<span class="font-mono">{hidden.repo}/{hidden.name}</span>
							{#if apps.canEdit && hidden.by === "workspace"}<Button variant="ghost" size="sm" onclick={() => void apps.unhide(hidden)}>Show again</Button>{/if}
						{/each}
					</div>
				{/if}

				<section class="mt-4 flex flex-col" data-apps-environments={envs.list.length}>
					<div class="flex min-h-9 flex-wrap items-center gap-2 pb-2">
						<h2 class="m-0 min-w-0 flex-1 text-body font-bold">Environments</h2>
						<span class="text-small text-fg-muted max-sm:order-last max-sm:basis-full">More copies of these apps, from a branch you choose, without a project</span>
						{#if envs.canEdit}
							<span class="flex flex-none" data-new-environment>
								<Button variant="secondary" size="sm" disabled={envs.full || envs.repos.length === 0} title={envs.full ? `A workspace has at most ${envs.max} environments.` : undefined} onclick={() => envs.create()}><Icon name="plus" size={16} class="flex-none" />New environment</Button>
							</span>
						{/if}
					</div>
					{#if envs.error && !envs.loaded}
						<Banner tone="red">{envs.error}</Banner>
					{:else if envs.list.length}
						<div class="flex flex-col divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface">
							{#each envs.list as env (env.id)}
								<EnvironmentRow
									name={env.name}
									slug={env.slug}
									sources={envs.sources(env)}
									running={env.running}
									total={env.total}
									open={envs.openId === env.id}
									busy={envs.envBusy(env)}
									blocked={!!apps.blocked}
									readOnly={!envs.canEdit}
									ontoggle={() => void envs.toggle(env)}
									onstart={() => void envs.all(env, "start")}
									onstop={() => void envs.all(env, "stop")}
									onmenu={(anchor) => (envMenu = envMenu?.id === env.id ? null : { id: env.id, anchor })}
								>
									{#if envs.viewError}
										<p class="m-0 px-4 py-3 text-body text-danger-text">{envs.viewError}</p>
									{:else if !envs.view}
										<div class="flex justify-center py-3"><Spinner size={12} /></div>
									{:else if envs.apps.length === 0}
										<p class="m-0 px-4 py-3 text-body text-fg-muted">This workspace has no apps yet. Add one above; every environment runs the same apps.</p>
									{:else}
										{#if envs.view.blocked}<div class="px-4 pt-3"><Banner tone="amber">{envs.view.blocked}</Banner></div>{/if}
										<div class="flex flex-col divide-y divide-line">
											{#each envs.apps as app (`${app.repo}/${app.name}`)}
												{@const ref = { repo: app.repo, name: app.name }}
												<AppRow
													layout="line"
													name={app.name}
													repo={app.repo}
													kind={app.spec.kind}
													summary={appSummary(app)}
													detail={appRunsFrom(app) || " "}
													internal={app.spec.kind === "database" || !app.spec.ports.some((port) => port.public && port.protocol !== "tcp")}
													state={app.instance?.state ?? null}
													error={app.instance?.error}
													urls={envs.urls(app)}
													source={app.source}
													missing={app.missing}
													envIssues={app.envIssues}
													onenv={() => envs.openEnv(app)}
													blocked={!!envs.view.blocked}
													readOnly={!envs.canEdit}
													busy={envs.appBusy(ref)}
													onstart={() => void envs.act(ref, "start")}
													onstop={() => void envs.act(ref, "stop")}
													onrestart={() => void envs.act(ref, "restart")}
													ondevice={hasDeviceLinks(app) ? () => envs.devices.show(ref) : undefined}
													onlogs={() => envs.openLogs(ref)}
													onterminal={app.spec.kind === "database" ? undefined : () => envs.openTerminal(ref)}
													onreset={() => envs.askReset(ref)}
												/>
											{/each}
										</div>
									{/if}
								</EnvironmentRow>
							{/each}
						</div>
					{:else if envs.loaded}
						<p class="m-0 rounded-panel border border-line bg-surface px-4 py-3 text-body text-fg-muted" data-apps-no-environments>No environments yet. A staging copy of these apps, or one of a branch someone pushed, runs here with addresses, data and env of its own.</p>
					{/if}
				</section>

				<section class="mt-4 flex flex-col" data-apps-domains data-apps-domain={settings?.domain ?? ""}>
					<div class="flex min-h-9 flex-wrap items-center gap-2 pb-2">
						<h2 class="m-0 flex-1 text-body font-bold">Domain</h2>
						{@render hosted(true)}
					</div>
					<div class="flex flex-col divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface">
						{#if apps.domains.length}
							<div role="radiogroup" aria-label="Domain for this workspace's apps" class="flex flex-col divide-y divide-line">
								{#each apps.domains as option (option.domain)}
									<DomainOptionRow domain={option.domain} runner={option.runnerName} reach={option.reach} proxiedBy={option.proxiedBy} selected={settings?.domain === option.domain} disabled={!apps.canEdit || apps.saving === "domain"} onselect={() => void apps.setDomain(option.domain)} />
								{/each}
							</div>
						{:else}
							<p class="m-0 px-4 py-3 text-body text-fg-muted" data-apps-no-domain>
								{hostedOn ? `${hostedOn.name} has no verified domain yet, so apps get no address. Add a domain in its settings, or turn on the free subdomain there.` : "No computer hosts this workspace's apps yet. Turn on Hosting on one of your computers and give it a domain."}
							</p>
						{/if}
						{#if proxied && hostedOn}
							<div class="flex items-start gap-3 bg-warn-bg px-4 py-2.5" role="status" data-apps-proxied={proxied.proxiedBy}>
								<Icon name="circle-alert" size={16} class="mt-1 flex-none text-warn-text" />
								<p class="m-0 min-w-0 flex-1 text-body"><span class="font-mono text-small">*.{proxied.domain}</span> belongs to {proxied.runnerName} and this workspace runs on {hostedOn.name}, so {proxied.proxiedBy} passes every request on. That extra hop can make the apps slower.</p>
							</div>
						{/if}
						<div class="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
							<p class="m-0 min-w-0 flex-1 basis-[260px] text-small text-fg-muted">Addresses are <span class="font-mono">{"{app}-{workspace}.{domain}"}</span>. A domain is set up once per computer, with one wildcard record. A computer can have several.</p>
							<span class="flex flex-none" data-open-runner-settings><Button variant="ghost" size="sm" onclick={openRunnerSettings}><Icon name="server" size={16} class="flex-none text-fg-muted" />Open computer settings</Button></span>
						</div>
					</div>
				</section>

				<section class="mt-4 flex flex-col" data-apps-previews={apps.previews.length}>
					<div class="flex min-h-9 flex-wrap items-center gap-2 pb-2">
						<h2 class="m-0 flex-1 text-body font-bold">Project previews</h2>
						<span class="text-small text-fg-muted">Who can open them</span>
						<span class="flex-none" data-preview-visibility={settings?.previewVisibility ?? "team"}>
							<Select size="sm" label="Who can open project previews" hideLabel disabled={!apps.canEdit || !settings || apps.saving === "visibility"} value={settings?.previewVisibility ?? "team"} options={VISIBILITY} onchange={(value) => void apps.setPreviewVisibility(value as "team" | "public")} />
						</span>
					</div>
					{#if apps.previews.length}
						<div class="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
							{#each apps.previews as preview (preview.containerId)}
								<AppRow layout="line" name={preview.title} href="{base}/c/{preview.slug}?tab=apps" repo={preview.slug} kind="service" summary={preview.summary} state={preview.state} error={preview.error} urls={preview.urls} source="project" readOnly />
							{/each}
						</div>
					{:else}
						<p class="m-0 rounded-panel border border-line bg-surface px-4 py-3 text-body text-fg-muted" data-apps-no-previews>No project runs a preview right now. A project starts one from its own branch, on its Apps view.</p>
					{/if}
					<p class="m-0 pt-2 text-small text-fg-muted">Applies to previews started from now on. An app that names who can open it keeps that.</p>
				</section>

				{#if apps.apps.length}
					<section class="mt-4 flex flex-col" data-apps-env>
						<div class="flex min-h-9 flex-wrap items-center gap-x-2 pb-2">
							<h2 class="m-0 flex-1 text-body font-bold">Environment</h2>
							<span class="text-small text-fg-muted">Values for all apps, a repository or one app. An app's settings list everything it gets</span>
						</div>
						<div class="rounded-panel border border-line bg-surface px-4 py-3">
							{#if !apps.env.loaded && apps.env.error}
								<Banner tone="red">{apps.env.error}</Banner>
							{:else if !apps.env.loaded}
								<div class="flex justify-center py-3"><Spinner size={12} /></div>
							{:else}
								<EnvEditor entries={apps.env.entries} repos={apps.repos.map((repo) => repo.slug)} apps={appRefs} readOnly={!apps.canEdit} dirty={apps.env.dirty} saving={apps.env.saving} error={apps.env.error} onchange={(entries) => apps.env.change(entries)} onsave={() => void apps.env.save()} onopenapp={(repo, name) => apps.openEnv(repo, name)} />
							{/if}
						</div>
					</section>
				{/if}
			{/if}
		</div>
	</div>
</div>

{#if repoMenu}
	{@const repo = repoMenu.repo}
	<Menu anchor={repoMenu.anchor} placement="bottom-end" width={220} label="More for {repo}" onclose={() => (repoMenu = null)}>
		<MenuItem onselect={() => ((repoMenu = null), apps.add(repo))}><span data-repo-command="add">Add app here</span></MenuItem>
		<MenuItem disabled={apps.savingDefault !== null} onselect={() => ((repoMenu = null), void apps.saveAsDefault(repo))}><span data-repo-command="default">Save as org default</span></MenuItem>
		<MenuItem disabled={apps.asking} onselect={() => ((repoMenu = null), void apps.setUpWithAgent())}><span data-repo-command="agent">Set up with the agent</span></MenuItem>
	</Menu>
{/if}

{#if envMenu}
	{@const env = envs.list.find((e) => e.id === envMenu?.id)}
	{#if env && envMenu}
		<Menu anchor={envMenu.anchor} placement="bottom-end" width={220} label="More for {env.name}" onclose={() => (envMenu = null)}>
			<MenuItem onselect={() => envCommand(env, (target) => envs.rename(target))}><span data-environment-command="rename">Rename</span></MenuItem>
			<MenuItem onselect={() => envCommand(env, (target) => envs.changeBranches(target))}><span data-environment-command="branches">Change branch</span></MenuItem>
			{#if env.running > 0}<MenuItem onselect={() => envCommand(env, (target) => void envs.all(target, "start"))}><span data-environment-command="start">Start the rest</span></MenuItem>{/if}
			<MenuItem onselect={() => envCommand(env, (target) => (envs.deleting = target))}><span class="text-danger-text" data-environment-command="delete">Delete</span></MenuItem>
		</Menu>
	{/if}
{/if}

{#if envs.draft}
	{@const draft = envs.draft}
	<Modal width={520} label={draft.mode === "create" ? "New environment" : "Change branch"} sheet onclose={() => (envs.draft = null)} data-dialog="environment">
		<DialogHeader title={draft.mode === "create" ? "New environment" : `Branches of ${draft.name}`} description={draft.mode === "create" ? "The workspace's apps again, with addresses, data and env of their own. No project is started." : "Running apps restart on the new branch."} />
		<DialogBody>
			{#if draft.mode === "create"}
				<TextField label="Name" value={draft.name} placeholder="Staging" autofocus hint="Its apps are at <app>-<name>-{workspace.slug}." oninput={(v) => (draft.name = v)} />
			{/if}
			{#each envs.repos as repo (repo.slug)}
				<div data-environment-repo={repo.slug}>
					<Select
						label={envs.repos.length > 1 ? `Branch of ${repo.slug}` : "Branch"}
						full
						disabled={envs.branchesLoading}
						value={draft.branches[repo.slug] ?? repo.base}
						options={(envs.branchOptions[repo.slug] ?? [repo.base]).map((b) => ({ value: b, label: b === repo.base ? `${b} (base branch)` : b }))}
						onchange={(v) => (draft.branches = { ...draft.branches, [repo.slug]: v })}
					/>
				</div>
			{/each}
			{#if draft.mode === "create"}
				<div class="flex items-center gap-2 text-body text-fg" data-environment-start>
					<Checkbox checked={draft.start} label="Start its apps now" onchange={(checked) => (draft.start = checked)} />
					<span>Start its apps now</span>
				</div>
			{/if}
			{#if draft.error}<p class="m-0 text-small text-danger-text" role="alert">{draft.error}</p>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => (envs.draft = null)}>Cancel</Button>
			<Button variant="primary" loading={draft.saving} disabled={draft.mode === "create" && !draft.name.trim()} onclick={() => void envs.saveDraft()}>{draft.mode === "create" ? "Create environment" : "Save branches"}</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if envs.renaming}
	{@const r = envs.renaming}
	<Modal width={460} label="Rename environment" sheet onclose={() => (envs.renaming = null)} data-dialog="environment-rename">
		<DialogHeader title="Rename {r.env.name}" description="Its addresses keep {r.env.slug}." />
		<DialogBody>
			<TextField label="Name" value={r.name} autofocus error={r.error} oninput={(v) => (r.name = v)} />
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => (envs.renaming = null)}>Cancel</Button>
			<Button variant="primary" loading={r.saving} disabled={!r.name.trim()} onclick={() => void envs.saveRename()}>Rename</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if envs.deleting}
	{@const env = envs.deleting}
	<ConfirmDialog
		title="Delete {env.name}?"
		body="Its apps are taken down and their data is removed: database volumes and credentials, free subdomains and its env values. The workspace's own apps and other environments are not touched."
		confirmLabel="Delete environment"
		tone="danger"
		busy={envs.deleteBusy}
		onconfirm={() => void envs.confirmDelete()}
		oncancel={() => (envs.deleting = null)}
	/>
{/if}

{#if envs.resetting}
	{@const target = envs.resetting}
	<ConfirmDialog title="Reset {target.name} in {target.envName}?" body="Removes its container, image and logs on the computer, in this environment only." confirmLabel="Reset" tone="danger" busy={envs.appBusy(target) === "reset"} onconfirm={() => void envs.confirmReset()} oncancel={() => (envs.resetting = null)}>
		<div class="flex items-center gap-2 text-body text-fg" data-keep-data>
			<Checkbox checked={envs.keepData} label="Keep data" onchange={(checked) => (envs.keepData = checked)} />
			<span>Keep its data: database volumes, credentials and its free subdomain</span>
		</div>
	</ConfirmDialog>
{/if}

{#if envs.logsOf}
	<Modal width={820} height={560} sheet label="Logs of {envs.logsOf.name} in {envs.logsOf.envName}" onclose={() => envs.closeLogs()}>
		<WindowHeader icon="list" title="Logs of {envs.logsOf.name}" subtitle="{envs.logsOf.envName}: {envs.logsOf.repo}/{envs.logsOf.name}" onclose={() => envs.closeLogs()} />
		<div class="flex min-h-0 flex-1 flex-col" data-dialog="environment-app-logs">
			<LogView
				class="min-h-0 flex-1"
				lines={envs.logLines}
				loading={envs.logsLoading}
				error={envs.logsError}
				live={!!envLogsApp?.instance && envLogsApp.instance.state !== "stopped" && envLogsApp.instance.state !== "error"}
				oncopy={() => void envs.copyLogs()}
			/>
		</div>
	</Modal>
{/if}

{#if envs.terminalOf}
	{@const ref = envs.terminalOf}
	<Modal width={820} height={560} sheet label="Terminal of {ref.name} in {ref.envName}" onclose={() => (envs.terminalOf = null)}>
		<WindowHeader icon="square-terminal" title="Terminal of {ref.name}" subtitle="{ref.envName}: {ref.repo}/{ref.name}" onclose={() => (envs.terminalOf = null)} />
		<div class="flex min-h-0 flex-1 flex-col" data-dialog="environment-app-terminal">
			<Terminal workspaceId={workspace.id} container={null} terminalId={() => envs.terminalId(ref)} active />
		</div>
	</Modal>
{/if}

{#if envs.envOf}
	{@const { ref, state: env } = envs.envOf}
	<Modal width={720} height={600} sheet label="Env of {ref.name} in {ref.envName}" onclose={() => (envs.envOf = null)} data-dialog="environment-app-env">
		<DialogHeader title="{ref.name} in {ref.envName}" description="Values set here win over the workspace's, for this environment only. A running app takes them at its next restart." />
		<DialogBody>
			{#if !env.loaded && env.error}
				<Banner tone="red">{env.error}</Banner>
			{:else if !env.loaded}
				<div class="flex justify-center py-3"><Spinner size={12} /></div>
			{:else}
				<AppEnvList vars={env.vars} layer={env.layer} siblings={env.siblings} draft={env.draft} saving={env.saving} error={env.error} readOnly={!envs.canEdit} onedit={(name) => env.edit(name)} ondraft={(patch) => env.patch(patch)} onlink={(app) => env.link(app)} onsave={() => void env.save()} oncancel={() => env.cancel()} onremove={(name) => void env.remove(name)} />
			{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => (envs.envOf = null)}>Done</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if apps.logsOf}
	<Modal width={820} height={560} sheet label="Logs of {apps.logsOf.name}" onclose={() => apps.closeLogs()}>
		<WindowHeader icon="list" title="Logs of {apps.logsOf.name}" subtitle="{apps.logsOf.repo}/{apps.logsOf.name}" onclose={() => apps.closeLogs()} />
		<div class="flex min-h-0 flex-1 flex-col" data-dialog="app-logs">
			<LogView
				class="min-h-0 flex-1"
				lines={apps.logLines}
				loading={apps.logsLoading}
				error={apps.logsError}
				live={!!logsApp?.instance && logsApp.instance.state !== "stopped" && logsApp.instance.state !== "error"}
				oncopy={() => void apps.copyLogs()}
			/>
		</div>
	</Modal>
{/if}

{#if apps.terminalOf}
	{@const ref = apps.terminalOf}
	<Modal width={820} height={560} sheet label="Terminal of {ref.name}" onclose={() => apps.closeTerminal()}>
		<WindowHeader icon="square-terminal" title="Terminal of {ref.name}" subtitle="{ref.repo}/{ref.name}" onclose={() => apps.closeTerminal()} />
		<div class="flex min-h-0 flex-1 flex-col" data-dialog="app-terminal">
			<Terminal workspaceId={workspace.id} container={null} terminalId={() => apps.terminalId(ref)} active />
		</div>
	</Modal>
{/if}

{#if apps.resetting}
	{@const target = apps.resetting}
	<ConfirmDialog title="Reset {target.name}?" body="Removes its container, image and logs on the computer. The config stays, and the app can be started again." confirmLabel="Reset" tone="danger" busy={apps.busy.get(`${target.repo}/${target.name}`) === "reset"} onconfirm={() => void apps.confirmReset()} oncancel={() => (apps.resetting = null)}>
		<div class="flex items-center gap-2 text-body text-fg" data-keep-data>
			<Checkbox checked={apps.keepData} label="Keep data" onchange={(checked) => (apps.keepData = checked)} />
			<span>Keep its data: database volumes, credentials and its free subdomain</span>
		</div>
	</ConfirmDialog>
{/if}

{#if apps.removing}
	{@const target = apps.removing}
	<ConfirmDialog
		title="Remove {target.name}?"
		body={target.source === "org" ? "It is an org default: it is hidden in this workspace and stays for the others. What runs of it here is taken down, with its data." : "Its config goes for this workspace and every project in it. What runs of it here is taken down, with its data."}
		confirmLabel="Remove"
		tone="danger"
		busy={apps.busy.get(`${target.repo}/${target.name}`) === "reset"}
		onconfirm={() => void apps.confirmRemove()}
		oncancel={() => (apps.removing = null)}
	/>
{/if}

{#if apps.editor}
	<ConfigDialog editor={apps.editor} onclose={() => (apps.editor = null)} />
{/if}

{#if apps.environments.devices.open}
	{@const device = apps.environments.devices.view(apps.environments.apps)}
	{#if device}
		<DeviceLinkDialog name={device.name} links={device.links} pending={device.pending} selected={apps.environments.devices.selected} onselect={(i) => apps.environments.devices.select(i)} copied={apps.environments.devices.copied} oncopy={(url) => void apps.environments.devices.copy(url)} onclose={() => apps.environments.devices.close()} />
	{/if}
{/if}

{#if apps.devices.open}
	{@const device = apps.devices.view(apps.data?.apps ?? [])}
	{#if device}
		<DeviceLinkDialog name={device.name} links={device.links} pending={device.pending} selected={apps.devices.selected} onselect={(i) => apps.devices.select(i)} copied={apps.devices.copied} oncopy={(url) => void apps.devices.copy(url)} onclose={() => apps.devices.close()} />
	{/if}
{/if}
