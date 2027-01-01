<script lang="ts">
	/*
	 * Org → General (O15; Pane round-3 settings.html): the org, its projects (each a folder), the run defaults and the
	 * danger zone. Stateless: the system is `./org-general.svelte.ts`.
	 */
	import { onMount } from "svelte";
	import { Button, ConfirmDialog, DangerZone, Icon, RadioGroup, Select, Skeleton, Switch, TextField, type DangerAction, type RadioOption } from "@yard/shared/ui";
	import { leaveBody } from "../people/leave.svelte.ts";
	import { projectLine, type OrgGeneralSystem } from "./org-general.svelte.ts";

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

	const RUN_OPTIONS: RadioOption[] = [
		{ value: "own_machine", label: "The member’s own machine", sub: "Fastest for small runs; stops when their machine sleeps or goes offline" },
		{ value: "remote_box", label: "Always a remote box", sub: "Keeps going when people go offline" },
	];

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
				<div class="p-setting" data-org-folder>
					<div class="p-setting-text"><span class="p-setting-label">Org folder</span><div class="p-setting-desc">Every project is a folder in here, synced to the org’s machines. Where it sits on disk depends on each machine’s setup</div></div>
					<div class="p-setting-ctl"><Button size="sm" icon="folder-open" href={system.filesHref}>Show in Files</Button></div>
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
					<div class="p-setting-text"><span class="p-setting-label">Agents send feedback</span><div class="p-setting-desc">Agents report what their environment lacks themselves, instead of offering a card</div></div>
					<div class="p-setting-ctl"><Switch label="Agents send feedback" checked={form.draft.agentFeedback} disabled={!system.canEdit} onchange={(on) => system.set("agentFeedback", on)} /></div>
				</div>
				{#if system.feedbackTo}
					<div class="p-setting" data-feedback-destination={system.feedbackTo.yardTeam ? "yard-team" : "admins"}>
						<div class="p-setting-text"><span class="p-setting-label">Where feedback goes</span><div class="p-setting-desc">{system.feedbackToText}</div></div>
					</div>
				{/if}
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

		<section class="p-setgroup" aria-labelledby="og-projects" data-org-projects>
			<div class="p-setgroup-head"><h2 id="og-projects">Projects</h2>{#if system.rows}<span class="p-c3">{system.rows.length} {system.rows.length === 1 ? "folder" : "folders"} in {org.name}</span>{/if}</div>
			<div class="p-setgroup-body">
				<div class="p-setting wide">
					<div class="p-setting-text og-projects-head">
						<span class="p-setting-desc">Each project is a folder of plain files. Its docs, prototypes, items, automations and repos live in its .yard folder.</span>
						{#if system.canEdit}<Button size="sm" icon="plus" href={system.newProjectHref}>New project…</Button>{/if}
					</div>
					<div class="og-boxes">
						{#if !system.rows}
							{#each { length: 3 }, i (i)}<div class="p-machine og-project" aria-hidden="true"><Skeleton width="8px" height="8px" /><Skeleton width="60%" /><span></span><span></span></div>{/each}
						{:else if system.rows.length === 0}
							<p class="p-c3 p-sm og-empty">No projects yet.</p>
						{:else}
							{#each system.rows as p (p.id)}
								{@const href = system.projectSettingsHref(p)}
								<div class="p-machine og-project" data-org-project={p.key ?? p.id}>
									<span class={["p-pdot", p.hue && `p-hue${p.hue}`]} aria-hidden="true"></span>
									<div class="p-machine-name"><span>{p.name}</span><span>{projectLine(p)}</span></div>
									<span class="p-c3 p-sm og-role">{p.role === "owner" ? "You own it" : p.role ? `You: ${p.role}` : ""}</span>
									{#if href}<a class="p-ib sm" {href} aria-label={`${p.name} settings`} title="Project settings"><Icon name="settings-2" class="p-i" /></a>{:else}<span></span>{/if}
								</div>
							{/each}
						{/if}
					</div>
				</div>
			</div>
		</section>

		<section class="p-setgroup" aria-labelledby="og-run" data-run-defaults>
			<div class="p-setgroup-head"><h2 id="og-run">Run defaults</h2><span class="p-c3">Projects can override these</span></div>
			<div class="p-setgroup-body">
				<div class={["p-setting wide", !system.canEdit && "is-disabled"]}>
					<div class="p-setting-text">
						<span class="p-setting-label">Default run location</span>
						<div class="p-setting-desc">Where agent runs, builds and tests start</div>
						<div class="og-radios"><RadioGroup label="Default run location" name="og-run-default" options={RUN_OPTIONS} value={form.draft.runDefault} disabled={!system.canEdit} onchange={(v) => system.set("runDefault", v as "own_machine" | "remote_box")} /></div>
					</div>
				</div>
				<div class={["p-setting", !system.canEdit && "is-disabled"]}>
					<div class="p-setting-text">
						<span class="p-setting-label">Wake offline boxes for runs</span>
						<div class="p-setting-desc">{form.draft.wakeOfflineBoxes ? "A run aimed at a sleeping box starts it first" : "Off: a run aimed at a box fails while the box is offline"}</div>
					</div>
					<div class="p-setting-ctl"><Switch label="Wake offline boxes for runs" checked={form.draft.wakeOfflineBoxes} disabled={!system.canEdit} onchange={(on) => system.set("wakeOfflineBoxes", on)} /></div>
				</div>
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Machines</span><div class="p-setting-desc" data-run-machines>{system.machinesLine}</div></div>
					<div class="p-setting-ctl"><Button size="sm" icon="hard-drive" href={system.machinesHref}>Manage machines</Button></div>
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
	.og-projects-head {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 8px;
	}
	.og-projects-head .p-setting-desc {
		margin: 0;
		flex: 1;
		min-width: 0;
	}
	.og-boxes {
		margin: 6px -14px -9px;
		border-top: 1px solid var(--line);
	}
	.og-project {
		grid-template-columns: 20px minmax(0, 1fr) auto 28px;
		height: 44px;
		padding: 0 14px;
	}
	.og-project > .p-pdot {
		justify-self: center;
	}
	.og-empty {
		margin: 0;
		padding: 12px 14px;
	}
	.og-radios {
		margin-top: 8px;
	}
	@media (max-width: 640px) {
		.og-field {
			min-width: 0;
			width: 100%;
		}
		.og-projects-head {
			flex-direction: column;
			align-items: flex-start;
		}
		.og-project {
			grid-template-columns: 20px minmax(0, 1fr) 28px;
		}
		.og-role {
			display: none;
		}
	}
</style>
