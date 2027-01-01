<script lang="ts">
	/* Demo of the O8 settings parts: the grouped nav, the unsaved-changes actions over a real SettingsForm, and the danger zone. */
	import { untrack } from "svelte";
	import { DangerZone, SettingsForm, SettingsNav, TextField, UnsavedBar, type DangerAction, type SettingsNavGroup } from "@yard/shared/ui";

	let { kind = "SettingsNav", alert = true, find = true, invalid = false, owner = true }: { kind?: string; alert?: boolean; find?: boolean; invalid?: boolean; owner?: boolean } = $props();

	const groups = $derived<SettingsNavGroup[]>([
		{ id: "you", label: "You", sub: "Ada", items: [
			{ id: "account", label: "Account and GitHub", href: "#account", icon: "user", count: "2 linked" },
			{ id: "notifications", label: "Notifications", href: "#notifications", icon: "bell" },
		] },
		{ id: "org", label: "Org", sub: "Northport Studio", items: [
			{ id: "general", label: "General", href: "#general", icon: "settings", alert: alert ? "1 error" : undefined },
			{ id: "members", label: "Members", href: "#members", icon: "users", count: 6 },
			{ id: "machines", label: "Machines", href: "#machines", icon: "hard-drive", count: 6 },
			{ id: "billing", label: "Billing", href: "#billing", icon: "credit-card" },
		] },
		{ id: "project", label: "Project", sub: "Ferry", items: [
			{ id: "p-general", label: "General", href: "#p-general", icon: "settings-2" },
			{ id: "p-repos", label: "Repos", href: "#p-repos", icon: "git-branch", count: 4 },
			{ id: "p-danger", label: "Danger zone", href: "#p-danger", icon: "octagon-alert" },
		] },
	]);
	let query = $state(""); // ui-state: the demo's find field

	const form = new SettingsForm({ name: "Northport Studio", slug: "northport-studio" });
	$effect(() => {
		const message = invalid ? "Use lowercase letters, numbers and dashes" : null;
		// error() reads `errors` as it writes it: untracked, or the effect re-runs itself until Svelte stops it.
		untrack(() => form.error("slug", message));
	});

	const actions = $derived<DangerAction[]>([
		{ id: "transfer", label: "Transfer ownership", description: "Make another member the owner. You stay an admin.", action: "Transfer org…", disabled: !owner, reason: "Only the owner can do this" },
		{ id: "delete", label: "Delete org", description: "Deletes Northport Studio for all 6 members and 1 guest: 5 project folders on every machine and all run history. Repos stay on GitHub.", action: "Delete org…", tone: "danger", icon: "trash-2", disabled: !owner, reason: "Only the owner can delete the org" },
	]);
	let pressed = $state(""); // ui-state: the last action pressed in the demo
</script>

{#if kind === "SettingsNav"}
	<div class="w-[260px]">
		<SettingsNav {groups} current="general" {query} onquery={find ? (value) => (query = value) : undefined} />
	</div>
{:else if kind === "UnsavedBar"}
	<div class="flex w-full max-w-[640px] flex-col gap-3">
		<div class="flex min-h-8 items-center justify-end">
			<UnsavedBar count={form.count} canSave={form.canSave} reason="Fix the org URL first" saving={form.saving} failure={form.failure} ondiscard={() => form.discard()} onsave={() => form.save(async (values) => values)} />
		</div>
		<TextField label="Name" value={form.draft.name} oninput={(value: string) => form.set("name", value)} />
		<TextField label="URL" value={form.draft.slug} error={form.errors.slug} oninput={(value: string) => form.set("slug", value)} />
	</div>
{:else}
	<div class="w-full max-w-[720px]">
		<DangerZone {actions} onaction={(id) => (pressed = id)} />
		{#if pressed}<p class="p-c3 p-sm mt-2">Opens the confirm dialog for “{pressed}”.</p>{/if}
	</div>
{/if}
