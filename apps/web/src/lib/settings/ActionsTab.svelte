<script lang="ts">
	/* Actions: versioning with git, where and how many runs, and what agents may do with actions. Saved on each change. */
	import { untrack } from "svelte";
	import { Banner, Checkbox, Select, SettingRow, SettingsSection, Spinner, TextField, Toggle } from "@yard/shared/ui";
	import { INBOUND_CHOICES, KEEP_CHOICES, PARALLEL_CHOICES, type ActionsSettingsState } from "./actions.svelte.ts";

	interface Props {
		actions: ActionsSettingsState;
	}

	let { actions }: Props = $props();

	$effect(() => untrack(() => void actions.load()));

	const value = $derived(actions.value);
	const off = $derived(!actions.canEdit || actions.saving);
	const keep = $derived(value ? (KEEP_CHOICES.some((c) => c.value === String(value.keepRunsDays)) ? KEEP_CHOICES : [...KEEP_CHOICES, { value: String(value.keepRunsDays), label: `${value.keepRunsDays} days` }]) : KEEP_CHOICES);
</script>

{#if actions.error}<Banner tone="red">{actions.error}</Banner>{/if}
{#if !actions.canEdit && value}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-actions-settings-readonly>Only owners of the workspace change these.</p>{/if}

{#if !value}
	{#if !actions.error}<div class="flex justify-center py-[24px]"><Spinner size={14} /></div>{/if}
{:else}
	<div data-settings-actions>
		<SettingsSection title="Version with git" description="Every action, workflow and script is a folder in a git repository.">
			<SettingRow label="Keep actions in a git repository" description={value.gitEnabled ? "Every save, a person's or an agent's, is a commit; drafts are branches." : "Off: Yard keeps versions itself, without a remote"}>
				<Toggle label="Keep actions in a git repository" checked={value.gitEnabled} disabled={off} onchange={(on) => void actions.change({ gitEnabled: on })} />
			</SettingRow>
			{#if value.gitEnabled}
				<SettingRow label="Remote" description="Pushed after every save; agents' changes too. owner/name of a repository the workspace's GitHub connection may push to.">
					<TextField mono size="sm" ariaLabel="Remote repository" placeholder="owner/name" value={actions.remote} disabled={off} oninput={(v) => (actions.remote = v)} onenter={() => actions.saveRemote()} onblur={() => actions.saveRemote()} data={{ "data-actions-remote": "" }} />
				</SettingRow>
				<SettingRow label="Branch" description="Drafts and agent proposals become branches off it">
					<TextField mono size="sm" ariaLabel="Branch" value={actions.branch} disabled={off} oninput={(v) => (actions.branch = v)} onenter={() => actions.saveBranch()} onblur={() => actions.saveBranch()} />
				</SettingRow>
				<SettingRow label="Changes made in the repository" description="Edits pushed from your machine show up here as a new version">
					<Select size="sm" hideLabel label="Changes made in the repository" value={value.inbound} options={INBOUND_CHOICES} disabled={off} onchange={(v) => void actions.change({ inbound: v as typeof value.inbound })} />
				</SettingRow>
			{/if}
		</SettingsSection>

		<SettingsSection title="Running">
			<SettingRow label="Computer" description="Where runs start; a step can pick another">
				<Select size="sm" hideLabel label="Computer" value={value.runnerId ?? ""} options={actions.runnerOptions} disabled={off} onchange={(v) => void actions.change({ runnerId: v || null })} />
			</SettingRow>
			<SettingRow label="Runs at the same time" description="Others queue">
				<Select size="sm" hideLabel label="Runs at the same time" value={String(Math.min(10, value.maxParallel))} options={PARALLEL_CHOICES} disabled={off} onchange={(v) => void actions.change({ maxParallel: Number(v) })} />
			</SettingRow>
			<SettingRow label="Keep run files and logs" description="files/ folders keep their own rules">
				<Select size="sm" hideLabel label="Keep run files and logs" value={String(value.keepRunsDays)} options={keep} disabled={off} onchange={(v) => void actions.change({ keepRunsDays: Number(v) })} />
			</SettingRow>
		</SettingsSection>

		<SettingsSection title="Agents and people">
			<SettingRow label="Agents may create and change actions" description="As drafts a person applies">
				<Toggle label="Agents may create and change actions" checked={value.agentsMayEdit} disabled={off} onchange={(on) => void actions.change({ agentsMayEdit: on })} />
			</SettingRow>
			<div class="flex min-w-0 flex-col gap-[6px]" data-actions-notify>
				<span class="text-(length:--text-md)/(--lh) text-fg">Who is told when a run waits</span>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">For an approval or a person outside Yard (a sign-in code). With nobody picked, the person who started the run is told.</span>
				{#if actions.members?.length}
					<div class="flex min-w-0 flex-wrap gap-x-4 gap-y-1">
						{#each actions.members as member (member.id)}
							<label class="flex items-center gap-2 text-(length:--text-md)/(--lh)"><Checkbox checked={value.notifyUserIds.includes(member.id)} label={member.name} disabled={off} onchange={(on) => actions.toggleNotify(member.id, on)} />{member.name}</label>
						{/each}
					</div>
				{:else}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">The person who started the run.</span>
				{/if}
			</div>
		</SettingsSection>
	</div>
{/if}
