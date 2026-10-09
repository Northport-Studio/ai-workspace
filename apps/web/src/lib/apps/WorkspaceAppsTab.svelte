<script lang="ts">
	/* Workspace settings → Apps: the runner they run on, the workspace's apps per repository, workspace env, and "Save as org default". */
	import { untrack } from "svelte";
	import { Banner, Button, EmptyState, EnvEditor, Select, SettingsListRow, SettingsSection, Spinner } from "@yard/shared/ui";
	import ConfigDialog from "./ConfigDialog.svelte";
	import type { WorkspaceAppsState } from "./workspace-apps.svelte.ts";

	interface Props {
		apps: WorkspaceAppsState;
	}

	let { apps }: Props = $props();

	$effect(() => untrack(() => void apps.load()));

	const AUTOMATIC = "__auto__";
	/** Where a runner's apps get their addresses: its verified domain, the free subdomain, both, or none yet. */
	const whereText = (runner: { domain: string | null; edgeDomain: string | null }) =>
		[runner.domain ? `*.${runner.domain}` : null, runner.edgeDomain ? `free subdomain on ${runner.edgeDomain}` : null].filter(Boolean).join(" and ") || "no verified domain yet";
	const runnerOptions = $derived([
		{ value: AUTOMATIC, label: "Automatic", hint: "This workspace's runner if it hosts, else one of the organization's" },
		...(apps.settings?.runners ?? []).map((runner) => ({ value: runner.id, label: runner.name, hint: `${whereText(runner)}, ${runner.online ? "online" : "offline"}` })),
	]);
	const appRefs = $derived(apps.configs.map((config) => ({ repo: config.repo, name: config.name })));
	const kindOf = (spec: { kind: string; engine?: string | null }) => (spec.kind === "database" && spec.engine ? `database, ${spec.engine}` : spec.kind);
</script>

<div class="contents" data-settings-apps>
	<SettingsSection title="Runs on" description="The runner this workspace's apps run on: one of yours with Hosting on (Runners → Settings → Hosting). Each app gets its own address under that runner's verified domain, or a free subdomain.">
		{#if !apps.settings}
			{#if apps.error}<Banner tone="red">{apps.error}</Banner>{:else}<div class="flex justify-center py-[12px]"><Spinner size={12} /></div>{/if}
		{:else}
			<div data-apps-runner-select>
				<Select label="Runs on" full disabled={!apps.canEdit || apps.busy === "runner"} value={apps.settings.runnerId ?? AUTOMATIC} options={runnerOptions} onchange={(value) => void apps.setRunner(value === AUTOMATIC ? null : value)} />
			</div>
			{#if apps.settings.runners.length === 0}
				<div data-apps-no-runner><Banner tone="amber">No runner of this organization has Hosting on yet. Turn it on in a runner's settings (Runners → Settings → Hosting) so apps can run.</Banner></div>
			{/if}
		{/if}
	</SettingsSection>

	<SettingsSection title="Apps" description="Every project in this workspace sees these. A project can try a new app first and promote it here; an org default can be hidden or replaced.">
		{#if !apps.loaded}
			<div class="flex justify-center py-[12px]"><Spinner size={12} /></div>
		{:else if apps.repos.length === 0}
			<EmptyState>This workspace has no repositories yet.</EmptyState>
		{:else}
			{#if apps.canEdit}
				<div class="flex flex-wrap items-center gap-[8px] rounded-panel border border-line px-[12px] py-[10px]" data-apps-setup>
					<span class="min-w-0 flex-[1_1_240px] text-small text-fg-muted">The agent looks at the repositories and proposes each app in the workspace chat. Nothing is saved until you confirm it there.</span>
					<Button variant="secondary" size="sm" loading={apps.asking} onclick={() => void apps.setUpWithAgent()}>Set up with the agent</Button>
				</div>
			{/if}
			{#each apps.byRepo as group (group.repo)}
				{@const notice = apps.notices[group.repo]}
				<div class="flex flex-col gap-[6px] rounded-panel border border-line px-[12px] py-[10px]" data-apps-settings-repo={group.repo}>
					<div class="flex flex-wrap items-center gap-[8px]">
						<span class="min-w-0 flex-1 truncate font-mono text-small font-semibold">{group.repo}</span>
						{#if apps.canEdit}
							<Button variant="ghost" size="sm" onclick={() => apps.add(group.repo)}>Add app</Button>
							<Button variant="secondary" size="sm" loading={apps.busy === group.repo} disabled={!group.configs.some((config) => !config.disabled)} onclick={() => void apps.saveAsDefault(group.repo)}>Save as org default</Button>
						{/if}
					</div>
					{#each group.configs as config (config.id)}
						<SettingsListRow title={config.name} meta={config.disabled ? "hidden in this workspace" : kindOf(config.spec)} busy={apps.busy === config.id}>
							{#snippet actions()}
								{#if apps.canEdit}
									{#if config.disabled}
										<Button variant="ghost" size="sm" onclick={() => void apps.setHidden(config, false)}>Show again</Button>
									{:else}
										<Button variant="ghost" size="sm" onclick={() => apps.edit(config)}>Edit</Button>
										<Button variant="ghost" size="sm" onclick={() => void apps.remove(config)}>Delete</Button>
									{/if}
								{/if}
							{/snippet}
						</SettingsListRow>
					{/each}
					{#each group.inherited as config (config.id)}
						<SettingsListRow title={config.name} meta={`${kindOf(config.spec)}, org default`} busy={apps.busy === config.id}>
							{#snippet actions()}
								{#if apps.canEdit}
									<Button variant="ghost" size="sm" onclick={() => apps.edit(config)}>Edit here</Button>
									<Button variant="ghost" size="sm" onclick={() => void apps.setHidden(config, true)}>Hide</Button>
								{/if}
							{/snippet}
						</SettingsListRow>
					{/each}
					{#if !group.configs.length && !group.inherited.length}
						<span class="text-small text-fg-muted">No apps.</span>
					{/if}
					{#if notice}
						<div data-apps-default-notice={notice.tone}><Banner tone={notice.tone}>{notice.text}</Banner></div>
					{/if}
				</div>
			{/each}
		{/if}
	</SettingsSection>

	<SettingsSection title="Env" description="Values for every project's apps. A project's own value wins; secrets are stored sealed and never shown again.">
		{#if !apps.env.loaded && apps.env.error}
			<Banner tone="red">{apps.env.error}</Banner>
		{:else if !apps.env.loaded}
			<div class="flex justify-center py-[12px]"><Spinner size={12} /></div>
		{:else}
			<EnvEditor entries={apps.env.entries} repos={apps.repos} apps={appRefs} readOnly={!apps.canEdit} dirty={apps.env.dirty} saving={apps.env.saving} error={apps.env.error} onchange={(entries) => apps.env.change(entries)} onsave={() => void apps.env.save()} />
		{/if}
	</SettingsSection>
</div>

{#if apps.editor}
	<ConfigDialog editor={apps.editor} onclose={() => (apps.editor = null)} />
{/if}
