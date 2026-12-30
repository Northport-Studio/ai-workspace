<script lang="ts">
	/* Organization settings, General: the name, the URL, what agents and apps do by default, and deleting it. */
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, SettingRow, SettingsHeading, TextField, Toggle } from "@yard/shared/ui";
	import type { OrgState } from "#lib/state/orgs.svelte.ts";
	import { GeneralSectionView } from "./general-section.svelte.ts";

	interface Props {
		orgState: OrgState;
	}

	let { orgState }: Props = $props();

	const org = $derived(orgState.org);
	const view = new GeneralSectionView(() => orgState);
	const { edit, cancel, save, setAgentFeedback, setReadableNames, openDelete, confirmDelete } = view;
</script>

{#snippet editor(field: "name" | "slug")}
	<form
		class="flex w-full flex-wrap items-start gap-[8px] md:w-auto"
		onsubmit={(event) => {
			event.preventDefault();
			save();
		}}
	>
		<TextField
			class="min-w-[200px] flex-1 md:w-[260px] md:flex-none"
			size="sm"
			autofocus
			autocomplete="off"
			name={field === "name" ? "organization" : "slug"}
			mono={field === "slug"}
			prefix={field === "slug" ? "useyard.app/" : undefined}
			error={view.fieldError}
			value={view.draft}
			oninput={(v) => (view.draft = v)}
			onkeydown={(event) => event.key === "Escape" && cancel()}
		/>
		<Button variant="primary" type="submit" size="sm" loading={view.saving}>Save</Button>
		<Button variant="ghost" size="sm" disabled={view.saving} onclick={cancel}>Cancel</Button>
	</form>
{/snippet}

<!-- The value chip and its Edit button stay together when the row wraps on a narrow screen. -->
{#snippet editable(field: "name" | "slug", value: string)}
	<div class="flex min-w-0 items-center gap-[10px]">
		<span class="min-w-0 truncate rounded-(--r-2) bg-bg px-2 py-1 text-(length:--text-sm)/(--lh) text-fg {field === 'slug' ? 'font-mono' : ''}">{value}</span>
		<Button variant="secondary" size="sm" onclick={() => edit(field)}>Edit</Button>
	</div>
{/snippet}

{#if org}
	<div class="flex w-full max-w-[640px] flex-col gap-3" data-page="settings-general">
		<SettingsHeading first title="General" description="Name and URL for this organization." />

		<SettingRow label="Organization name" description="Shown across workspaces" value={orgState.isAdmin ? undefined : org.name}>
			{#if view.editing === "name"}
				{@render editor("name")}
			{:else if orgState.isAdmin}
				{@render editable("name", org.name)}
			{/if}
		</SettingRow>

		<SettingRow label="URL" description="Used in links and git remotes" value={orgState.isAdmin ? undefined : `useyard.app/${org.slug}`}>
			{#if view.editing === "slug"}
				{@render editor("slug")}
			{:else if orgState.isAdmin}
				{@render editable("slug", `useyard.app/${org.slug}`)}
			{/if}
		</SettingRow>

		<SettingsHeading title="Agents" />
		<SettingRow label="Let agents send feedback about the environment to Yard" description="When a tool, a library or a limit is missing in their container, agents tell the Yard team themselves, with the computer's details, instead of offering a feedback card. At most 5 per turn." value={orgState.isAdmin ? undefined : org.agentFeedback ? "On" : "Off"}>
			{#if orgState.isAdmin}
				<span data-setting-agent-feedback><Toggle checked={org.agentFeedback} label="Let agents send feedback about the environment to Yard" disabled={view.savingFeedback} onchange={setAgentFeedback} /></span>
			{/if}
		</SettingRow>

		<SettingsHeading title="Apps" />
		<SettingRow label="Readable free subdomains" description="Apps on a computer with Free subdomain on get <app>-<random id>.yrd.sh. On: <app>-<repo>-<organization>.yrd.sh instead, easier to read and to guess. Names already given out stay as they are." value={orgState.isAdmin ? undefined : org.publicReadableNames ? "On" : "Off"}>
			{#if orgState.isAdmin}
				<span data-setting-readable-names><Toggle checked={org.publicReadableNames} label="Readable free subdomains" disabled={view.savingNames} onchange={setReadableNames} /></span>
			{/if}
		</SettingRow>

		{#if !orgState.isAdmin}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Only admins can change these settings.</p>
		{/if}

		{#if org.role === "owner"}
			<SettingsHeading title="Danger zone" />
			<SettingRow tone="danger" label="Delete organization" description="Removes the organization, its workspaces and its members. This cannot be undone.">
				<Button variant="danger" size="sm" onclick={openDelete}>Delete…</Button>
			</SettingRow>
		{/if}
	</div>

	{#if view.deleteOpen}
		<!-- ConfirmDialog has no room for a field, so this is the same dialog built from its parts. -->
		<Modal width={460} label="Delete organization" onclose={() => !view.deleting && (view.deleteOpen = false)}>
			<form
				class="contents"
				onsubmit={(event) => {
					event.preventDefault();
					confirmDelete();
				}}
			>
				<DialogHeader title="Delete {org.name}?" />
				<DialogBody>
					<p class="m-0 text-(length:--text-md)/(--lh) text-fg">
						This removes the organization with its workspaces, members and pending invites for everyone. It cannot be undone.
					</p>
					<TextField label="Type {org.slug} to confirm" name="confirm-name" autocomplete="off" error={view.deleteError} value={view.deleteText} oninput={(v) => (view.deleteText = v)} />
				</DialogBody>
				<DialogFooter>
					<Button variant="ghost" size="sm" disabled={view.deleting} onclick={() => (view.deleteOpen = false)}>Cancel</Button>
					<Button type="submit" variant="danger" size="sm" class="px-[14px]!" loading={view.deleting} disabled={view.deleteText.trim().toLowerCase() !== org.slug}>Delete organization</Button>
				</DialogFooter>
			</form>
		</Modal>
	{/if}
{/if}
