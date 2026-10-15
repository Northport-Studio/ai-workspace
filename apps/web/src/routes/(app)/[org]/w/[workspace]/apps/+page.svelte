<script lang="ts">
	/*
	 * Apps: what the workspace's repositories run on its runner, each under the runner's domain. The workspace's own
	 * apps per repository, the domain their addresses are under, and the previews of its open projects.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { AppRow, Banner, Button, Checkbox, ConfirmDialog, DomainOptionRow, EmptyState, EnvEditor, Icon, IconButton, LogView, Menu, MenuItem, Modal, Select, Spinner } from "@yard/shared/ui";
	import { AppsPage, appRunsFrom, appSummary } from "#lib/apps/apps-page.svelte.ts";
	import ConfigDialog from "#lib/apps/ConfigDialog.svelte";
	import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import Terminal from "#lib/terminal/Terminal.svelte";
	import { useSession } from "#lib/state/workspace.svelte.ts";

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
		{ value: AUTOMATIC, label: !settings?.runnerId && hostedOn ? `${hostedOn.name}, chosen for you` : "Chosen for you", hint: "This workspace's runner if it hosts, else one of the organization's" },
		...(settings?.runners ?? []).map((runner) => ({ value: runner.id, label: runner.name, hint: runner.online ? "Online" : "Offline" })),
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

	// A repository's own menu: one at a time.
	let repoMenu = $state<{ repo: string; anchor: HTMLElement } | null>(null);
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
		<div class="mx-auto flex w-full max-w-[1000px] flex-col gap-5 px-8 pb-16 pt-6 max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			<header class="flex flex-wrap items-start gap-x-4 gap-y-3">
				<div class="flex min-w-0 flex-1 basis-[320px] flex-col gap-1">
					<h1 class="m-0 text-h1 font-bold">Apps</h1>
					<p class="m-0 text-body text-fg-muted">Run what a repository contains on your runner. Every app gets a name under the runner's domain, so there is no DNS to set up per app.</p>
				</div>
				{#if apps.canEdit}
					<span class="flex flex-none" data-add-app><Button variant="primary" disabled={apps.repos.length === 0} title={apps.repos.length === 0 ? "Add a repository to the workspace first." : undefined} onclick={() => apps.add()}>Add app</Button></span>
				{/if}
			</header>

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
							{#snippet action()}<Button variant="secondary" size="sm" onclick={openRunnerSettings}>Open runner settings</Button>{/snippet}
						</Banner>
					</div>
				{/if}

				{#each apps.groups as group, index (group.repo)}
					<section class="flex flex-col" data-apps-repo={group.repo}>
						<div class="flex min-h-9 flex-wrap items-center gap-2 pb-2">
							<h2 class="m-0 min-w-0 flex-1 truncate text-body font-bold max-sm:basis-full">{group.title}</h2>
							{@render hosted(index === 0)}
							{#if apps.canEdit}
								<IconButton label="More for {group.repo}" active={repoMenu?.repo === group.repo} onclick={(event) => (repoMenu = repoMenu?.repo === group.repo ? null : { repo: group.repo, anchor: event.currentTarget as HTMLElement })}><Icon name="dots" size={16} /></IconButton>
							{/if}
						</div>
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
							<h2 class="m-0 min-w-0 flex-1 truncate text-body font-bold max-sm:basis-full">Apps of this workspace</h2>
							{@render hosted(true)}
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

				<section class="flex flex-col" data-apps-domains data-apps-domain={settings?.domain ?? ""}>
					<div class="flex min-h-9 flex-wrap items-center gap-x-2 pb-2">
						<h2 class="m-0 flex-1 text-body font-bold">Domain</h2>
						<span class="text-small text-fg-muted">Addresses are <span class="font-mono">{"{app}-{workspace}.{domain}"}</span></span>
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
								{hostedOn ? `${hostedOn.name} has no verified domain yet, so apps get no address. Add a domain in its settings, or turn on the free subdomain there.` : "No runner hosts this workspace's apps yet. Turn on Hosting on one of your runners and give it a domain."}
							</p>
						{/if}
						{#if proxied && hostedOn}
							<div class="flex items-start gap-3 bg-warn-bg px-4 py-2.5" role="status" data-apps-proxied={proxied.proxiedBy}>
								<Icon name="alert" size={16} class="mt-1 flex-none text-warn-text" />
								<p class="m-0 min-w-0 flex-1 text-body"><span class="font-mono text-small">*.{proxied.domain}</span> belongs to {proxied.runnerName} and this workspace runs on {hostedOn.name}, so {proxied.proxiedBy} passes every request on. That extra hop can make the apps slower.</p>
							</div>
						{/if}
						<div class="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
							<p class="m-0 min-w-0 flex-1 basis-[260px] text-small text-fg-muted">A domain is set up once per runner, with one wildcard record. A runner can have several.</p>
							<span class="flex flex-none" data-open-runner-settings><Button variant="ghost" size="sm" onclick={openRunnerSettings}><Icon name="server" size={16} class="flex-none text-fg-muted" />Open runner settings</Button></span>
						</div>
					</div>
				</section>

				<section class="flex flex-col" data-apps-previews={apps.previews.length}>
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
					<section class="flex flex-col" data-apps-env>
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

{#if apps.logsOf}
	<Modal width={820} height={560} sheet label="Logs of {apps.logsOf.name}" onclose={() => apps.closeLogs()}>
		<div class="flex min-h-0 flex-1 flex-col" data-dialog="app-logs">
			<LogView
				class="min-h-0 flex-1"
				title="{apps.logsOf.repo}/{apps.logsOf.name}"
				lines={apps.logLines}
				loading={apps.logsLoading}
				error={apps.logsError}
				live={!!logsApp?.instance && logsApp.instance.state !== "stopped" && logsApp.instance.state !== "error"}
				oncopy={() => void apps.copyLogs()}
				onclose={() => apps.closeLogs()}
			/>
		</div>
	</Modal>
{/if}

{#if apps.terminalOf}
	{@const ref = apps.terminalOf}
	<Modal width={820} height={560} sheet label="Terminal of {ref.name}" onclose={() => apps.closeTerminal()}>
		<div class="flex min-h-0 flex-1 flex-col" data-dialog="app-terminal">
			<Terminal workspaceId={workspace.id} container={null} terminalId={() => apps.terminalId(ref)} active />
		</div>
	</Modal>
{/if}

{#if apps.resetting}
	{@const target = apps.resetting}
	<ConfirmDialog title="Reset {target.name}?" body="Removes its container, image and logs on the runner. The config stays, and the app can be started again." confirmLabel="Reset" tone="danger" busy={apps.busy.get(`${target.repo}/${target.name}`) === "reset"} onconfirm={() => void apps.confirmReset()} oncancel={() => (apps.resetting = null)}>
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
