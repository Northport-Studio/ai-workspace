<script lang="ts">
	/* Org → General and Danger zone (O15). Stateless: the system is `./org-general.svelte.ts`. */
	import { onMount } from "svelte";
	import { ConfirmDialog, DangerZone, Select, Switch, TextField, type DangerAction } from "@yard/shared/ui";
	import { leaveBody } from "../people/leave.svelte.ts";
	import type { OrgGeneralSystem } from "./org-general.svelte.ts";

	interface Props {
		system: OrgGeneralSystem;
	}

	let { system }: Props = $props();
	const form = $derived(system.form);
	const org = $derived(system.org);
	const host = typeof location === "undefined" ? "yard" : location.host;

	const actions = $derived<DangerAction[]>([
		{
			id: "transfer",
			label: "Transfer ownership",
			description: "Hand the organization to another member. They become its owner; you stay on as an admin.",
			action: "Transfer…",
			icon: "arrow-right-left",
			disabled: !system.isOwner || system.heirs.length === 0,
			reason: !system.isOwner ? "Only the owner can transfer it" : "No other member to hand it to",
		},
		{
			id: "leave",
			label: "Leave organization",
			description: `You lose access to ${org?.name ?? "the organization"} and its projects. Your chats and work stay with it.`,
			action: "Leave…",
			icon: "log-out",
			disabled: !!system.leaveReason,
			reason: system.leaveReason ?? undefined,
		},
		{
			id: "delete",
			label: "Delete organization",
			description: `Deletes ${org?.name ?? "the organization"} for all ${system.orgState.members.length} members: projects, chats, files and settings. This cannot be undone.`,
			action: "Delete organization…",
			tone: "danger",
			icon: "trash",
			disabled: !system.isOwner,
			reason: "Only the owner can delete it",
		},
	]);

	onMount(system.mount);
</script>

{#if org}
	<div class="p-settings" data-org-section="general">
		<section class="p-setgroup" aria-labelledby="og-org">
			<div class="p-setgroup-head"><h2 id="og-org">Organization</h2>{#if !system.canEdit}<span class="p-c3">Only admins change these</span>{/if}</div>
			<div class="p-setgroup-body">
				<div class={["p-setting", !system.canEdit && "is-disabled"]}>
					<div class="p-setting-text"><span class="p-setting-label">Name</span><div class="p-setting-desc">Shown in the switcher, invites and emails</div></div>
					<div class="p-setting-ctl og-field"><TextField ariaLabel="Name" value={form.draft.name} error={form.errors.name} disabled={!system.canEdit} oninput={(v) => system.set("name", v)} /></div>
				</div>
				<div class={["p-setting", !system.canEdit && "is-disabled"]}>
					<div class="p-setting-text"><span class="p-setting-label">URL</span><div class="p-setting-desc">Changing it keeps the old address working</div></div>
					<div class="p-setting-ctl og-field"><TextField ariaLabel="URL" mono prefix={`${host}/`} value={form.draft.slug} error={form.errors.slug} disabled={!system.canEdit} oninput={(v) => system.set("slug", v.toLowerCase())} /></div>
				</div>
				<div class={["p-setting wide", !system.canEdit && "is-disabled"]}>
					<div class="p-setting-text"><span class="p-setting-label">Description</span><div class="p-setting-desc">One line about what the organization does</div></div>
					<TextField ariaLabel="Description" value={form.draft.description} error={form.errors.description} hint={`${form.draft.description.length} / 280`} disabled={!system.canEdit} oninput={(v) => system.set("description", v)} />
				</div>
				<div class={["p-setting", !system.canEdit && "is-disabled"]}>
					<div class="p-setting-text"><span class="p-setting-label">New members start in</span><div class="p-setting-desc">The project someone lands in after accepting an invite</div></div>
					<div class="p-setting-ctl">
						<Select size="sm" label="New members start in" hideLabel value={form.draft.startMembersIn} options={[{ value: "", label: "No project" }, ...system.projects]} disabled={!system.canEdit} onchange={(v) => system.set("startMembersIn", v)} />
					</div>
				</div>
				<div class={["p-setting", !system.isOwner && "is-disabled"]} data-owner-only>
					<div class="p-setting-text">
						<span class="p-setting-label">Time zone</span>
						<div class="p-setting-desc">{system.isOwner ? "When daily jobs, digests and usage months turn over" : "Only the owner changes the time zone"}</div>
					</div>
					<div class="p-setting-ctl"><Select size="sm" label="Time zone" hideLabel value={form.draft.timeZone} options={system.zones} disabled={!system.isOwner} onchange={(v) => system.set("timeZone", v)} /></div>
				</div>
			</div>
		</section>

		<section class="p-setgroup" aria-labelledby="og-agents">
			<div class="p-setgroup-head"><h2 id="og-agents">Sharing</h2></div>
			<div class="p-setgroup-body">
				<div class={["p-setting", !system.canEdit && "is-disabled"]}>
					<div class="p-setting-text"><span class="p-setting-label">Agents send feedback</span><div class="p-setting-desc">Agents report what their environment lacks to Yard themselves, instead of offering a card</div></div>
					<div class="p-setting-ctl"><Switch label="Agents send feedback" checked={form.draft.agentFeedback} disabled={!system.canEdit} onchange={(on) => system.set("agentFeedback", on)} /></div>
				</div>
				<div class={["p-setting", !system.canEdit && "is-disabled"]}>
					<div class="p-setting-text"><span class="p-setting-label">Readable app names</span><div class="p-setting-desc">New free subdomains read app-repo-org instead of a random id</div></div>
					<div class="p-setting-ctl"><Switch label="Readable app names" checked={form.draft.publicReadableNames} disabled={!system.canEdit} onchange={(on) => system.set("publicReadableNames", on)} /></div>
				</div>
				<div class={["p-setting", !system.canEdit && "is-disabled"]} data-public-doc-links>
					<div class="p-setting-text">
						<span class="p-setting-label">Public doc links</span>
						<div class="p-setting-desc">{form.draft.allowPublicDocLinks ? "A doc can be shared with anyone who has its link, without signing in" : "Off: no doc opens without signing in. Turning it off ends every link made so far; turning it on again does not bring them back"}</div>
					</div>
					<div class="p-setting-ctl"><Switch label="Public doc links" checked={form.draft.allowPublicDocLinks} disabled={!system.canEdit} onchange={(on) => system.set("allowPublicDocLinks", on)} /></div>
				</div>
			</div>
		</section>

		<DangerZone {actions} onaction={(id) => (id === "transfer" ? system.openTransfer() : id === "leave" ? system.leave.ask() : system.openDelete())} />
	</div>

	{#if system.leave.open}
		<ConfirmDialog
			tone="danger"
			title={`Leave ${org.name}?`}
			body={system.leave.error ?? leaveBody(org.name, org.role)}
			confirmLabel="Leave"
			busy={system.leave.busy}
			onconfirm={system.leave.confirm}
			oncancel={system.leave.cancel}
			data-leave-confirm=""
		/>
	{/if}

	{#if system.transferOpen}
		<ConfirmDialog
			title={`Transfer ${org.name}?`}
			body="They become the owner and can delete the organization. You stay on as an admin, and cannot undo this yourself."
			confirmLabel="Transfer"
			busy={system.transferring}
			confirmDisabled={!system.transferTo}
			onconfirm={system.confirmTransfer}
			oncancel={() => (system.transferOpen = false)}
		>
			<Select label="New owner" full value={system.transferTo} options={system.heirs} onchange={(v) => (system.transferTo = v)} />
		</ConfirmDialog>
	{/if}

	{#if system.deleteOpen}
		<ConfirmDialog
			tone="danger"
			title={`Delete ${org.name}?`}
			body={`Everything in it goes for all ${system.orgState.members.length} members. This cannot be undone.`}
			confirmLabel="Delete organization"
			busy={system.deleting}
			confirmDisabled={!system.deleteMatches}
			onconfirm={system.confirmDelete}
			oncancel={() => (system.deleteOpen = false)}
		>
			<TextField label={`Type ${org.slug} to confirm`} mono autofocus autocomplete="off" value={system.deleteText} error={system.deleteError} oninput={(v) => (system.deleteText = v)} onenter={() => void system.confirmDelete()} />
		</ConfirmDialog>
	{/if}
{/if}

<style>
	.og-field {
		min-width: 260px;
	}
</style>
