<script lang="ts">
	/* Organization settings, General: the name, the URL, what agents and apps do by default, and deleting it. */
	import { goto } from "$app/navigation";
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, SettingRow, SettingsHeading, TextField, Toggle } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { LAST_ORG_KEY } from "#lib/format/nav.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { orgSettingsUrl } from "./tabs.ts";

	const orgState = getOrgState();
	const org = $derived(orgState.org);

	/** The row being edited inline, with its draft value. */
	let editing = $state<"name" | "slug" | null>(null);
	let draft = $state("");
	let saving = $state(false);
	let fieldError = $state<string | null>(null);

	let deleteOpen = $state(false);
	let deleteText = $state("");
	let deleting = $state(false);
	let deleteError = $state<string | null>(null);

	function edit(field: "name" | "slug") {
		if (!org) return;
		editing = field;
		draft = field === "name" ? org.name : org.slug;
		fieldError = null;
	}

	function cancel() {
		editing = null;
		fieldError = null;
	}

	async function save() {
		if (!org || !editing || saving) return;
		const value = draft.trim();
		if (value === (editing === "name" ? org.name : org.slug)) return cancel();
		if (!value) {
			fieldError = editing === "name" ? "Give the organization a name." : "Enter a URL.";
			return;
		}
		saving = true;
		const field = editing;
		const ok = await orgState.update(field === "name" ? { name: value } : { slug: value });
		saving = false;
		if (!ok) {
			fieldError = orgState.error;
			return;
		}
		editing = null;
		toasts.show(field === "name" ? "Organization renamed" : "URL changed");
		// The switcher and `/app` read the org list from the session.
		await auth.refresh();
		// The address of every page of the organization changed: its home, with this section still open.
		if (field === "slug" && orgState.org) await goto(orgSettingsUrl(`/${orgState.org.slug}`, "general"), { replaceState: true });
	}

	let savingFeedback = $state(false);
	/** Agents report what their environment lacks with `yard feedback` themselves, instead of offering a card. */
	async function setAgentFeedback(on: boolean) {
		if (!org || savingFeedback) return;
		savingFeedback = true;
		const ok = await orgState.update({ agentFeedback: on });
		savingFeedback = false;
		toasts.show(ok ? (on ? "Agents can send feedback to Yard" : "Agents offer feedback cards") : (orgState.error ?? "Could not save"));
	}

	let savingNames = $state(false);
	/** Free names on the public edge: `<app>-<repo>-<org>` instead of `<app>-<random id>`, for apps that get one from now on. */
	async function setReadableNames(on: boolean) {
		if (!org || savingNames) return;
		savingNames = true;
		const ok = await orgState.update({ publicReadableNames: on });
		savingNames = false;
		toasts.show(ok ? (on ? "New free subdomains name the app, repository and organization" : "New free subdomains get a random id") : (orgState.error ?? "Could not save"));
	}

	function openDelete() {
		deleteText = "";
		deleteError = null;
		deleteOpen = true;
	}

	async function confirmDelete() {
		if (!org || deleting || deleteText.trim() !== org.name) return;
		deleting = true;
		const ok = await orgState.remove();
		if (!ok) {
			deleting = false;
			deleteError = orgState.error;
			return;
		}
		localStorage.removeItem(LAST_ORG_KEY);
		await auth.refresh();
		toasts.show(`${org.name} was deleted`);
		await goto("/app");
	}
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
			error={fieldError}
			value={draft}
			oninput={(v) => (draft = v)}
			onkeydown={(event) => event.key === "Escape" && cancel()}
		/>
		<Button variant="primary" type="submit" size="sm" loading={saving}>Save</Button>
		<Button variant="ghost" size="sm" disabled={saving} onclick={cancel}>Cancel</Button>
	</form>
{/snippet}

<!-- The value chip and its Edit button stay together when the row wraps on a narrow screen. -->
{#snippet editable(field: "name" | "slug", value: string)}
	<div class="flex min-w-0 items-center gap-[10px]">
		<span class="min-w-0 truncate rounded-control bg-bg px-2 py-1 text-small text-fg {field === 'slug' ? 'font-mono' : ''}">{value}</span>
		<Button variant="secondary" size="sm" onclick={() => edit(field)}>Edit</Button>
	</div>
{/snippet}

{#if org}
	<div class="flex w-full max-w-[640px] flex-col gap-3" data-page="settings-general">
		<SettingsHeading first title="General" description="Name and URL for this organization." />

		<SettingRow label="Organization name" description="Shown across workspaces" value={orgState.isAdmin ? undefined : org.name}>
			{#if editing === "name"}
				{@render editor("name")}
			{:else if orgState.isAdmin}
				{@render editable("name", org.name)}
			{/if}
		</SettingRow>

		<SettingRow label="URL" description="Used in links and git remotes" value={orgState.isAdmin ? undefined : `useyard.app/${org.slug}`}>
			{#if editing === "slug"}
				{@render editor("slug")}
			{:else if orgState.isAdmin}
				{@render editable("slug", `useyard.app/${org.slug}`)}
			{/if}
		</SettingRow>

		<SettingsHeading title="Agents" />
		<SettingRow label="Let agents send feedback about the environment to Yard" description="When a tool, a library or a limit is missing in their container, agents tell the Yard team themselves, with the runner's details, instead of offering a feedback card. At most 5 per turn." value={orgState.isAdmin ? undefined : org.agentFeedback ? "On" : "Off"}>
			{#if orgState.isAdmin}
				<span data-setting-agent-feedback><Toggle checked={org.agentFeedback} label="Let agents send feedback about the environment to Yard" disabled={savingFeedback} onchange={setAgentFeedback} /></span>
			{/if}
		</SettingRow>

		<SettingsHeading title="Apps" />
		<SettingRow label="Readable free subdomains" description="Apps on a runner with Free subdomain on get <app>-<random id>.yrd.sh. On: <app>-<repo>-<organization>.yrd.sh instead, easier to read and to guess. Names already given out stay as they are." value={orgState.isAdmin ? undefined : org.publicReadableNames ? "On" : "Off"}>
			{#if orgState.isAdmin}
				<span data-setting-readable-names><Toggle checked={org.publicReadableNames} label="Readable free subdomains" disabled={savingNames} onchange={setReadableNames} /></span>
			{/if}
		</SettingRow>

		{#if !orgState.isAdmin}
			<p class="m-0 text-small text-fg-muted">Only admins can change these settings.</p>
		{/if}

		{#if org.role === "owner"}
			<SettingsHeading title="Danger zone" />
			<SettingRow tone="danger" label="Delete organization" description="Removes the organization, its workspaces and its members. This cannot be undone.">
				<Button variant="danger" size="sm" onclick={openDelete}>Delete…</Button>
			</SettingRow>
		{/if}
	</div>

	{#if deleteOpen}
		<!-- ConfirmDialog has no room for a field, so this is the same dialog built from its parts. -->
		<Modal width={460} label="Delete organization" onclose={() => !deleting && (deleteOpen = false)}>
			<form
				class="contents"
				onsubmit={(event) => {
					event.preventDefault();
					confirmDelete();
				}}
			>
				<DialogHeader title="Delete {org.name}?" />
				<DialogBody>
					<p class="m-0 text-body text-fg">
						This removes the organization with its workspaces, members and pending invites for everyone. It cannot be undone.
					</p>
					<TextField label="Type {org.name} to confirm" name="confirm-name" autocomplete="off" error={deleteError} value={deleteText} oninput={(v) => (deleteText = v)} />
				</DialogBody>
				<DialogFooter>
					<Button variant="ghost" size="sm" disabled={deleting} onclick={() => (deleteOpen = false)}>Cancel</Button>
					<Button type="submit" variant="danger" size="sm" class="px-[14px]!" loading={deleting} disabled={deleteText.trim() !== org.name}>Delete organization</Button>
				</DialogFooter>
			</form>
		</Modal>
	{/if}
{/if}
