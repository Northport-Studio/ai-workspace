<script lang="ts">
	import { Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Modal, PageHeader, RunnerRow, TextField } from "@horus/shared/ui";
	import { copyText } from "#lib/state/nav.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { type CreatedRunner, type Runner, runnerSpec, RunnersState } from "#lib/state/runners.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const org = getOrgState();
	const runners = new RunnersState(() => org.org?.id);

	$effect(() => {
		if (!org.org?.id) return;
		return runners.watch();
	});

	let registerOpen = $state(false);
	let name = $state("");
	let registering = $state(false);
	let nameError = $state<string | null>(null);
	/** Set once a runner is registered: the token is shown this one time. */
	let created = $state<CreatedRunner | null>(null);
	let removing = $state<Runner | null>(null);
	let removeBusy = $state(false);

	const createdOnline = $derived(created ? (runners.runners.find((r) => r.id === created!.runner.id)?.online ?? false) : false);

	function openRegister() {
		name = "";
		nameError = null;
		created = null;
		registerOpen = true;
	}

	async function register() {
		const value = name.trim().toLowerCase();
		if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(value)) {
			nameError = "Use 3–40 lowercase letters, numbers and dashes.";
			return;
		}
		registering = true;
		created = await runners.register(value);
		registering = false;
		if (!created) nameError = runners.error;
	}

	async function copyCommand() {
		if (created && (await copyText(created.command))) toasts.show("Command copied");
		else toasts.show("Copy failed. Select the command and copy it by hand.", "error");
	}

	async function confirmRemove() {
		if (!removing) return;
		removeBusy = true;
		const ok = await runners.remove(removing.id);
		removeBusy = false;
		if (ok) {
			toasts.show(`Removed ${removing.name}`);
			removing = null;
		} else {
			toasts.show(runners.error ?? "Could not remove the runner", "error");
		}
	}
</script>

<svelte:head><title>Runners · {org.org?.name ?? "Horus"}</title></svelte:head>

<div class="contents" data-page="runners">
	<PageHeader
		title="Runners"
		description="Runners host workspace files, containers, worktrees and terminals. The API only brokers: auth, database, signed upload URLs. If a runner goes offline, its workspaces become read-only from persistent storage."
	>
		{#snippet action()}
			{#if org.isAdmin}
				<Button variant="outline" class="font-semibold" onclick={openRegister}>+ Register runner</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#if runners.loaded && runners.runners.length === 0}
		<EmptyState class="rounded-[14px]! p-[18px]! text-[13px]!">
			No runners yet. {org.isAdmin ? "Register one on a server or on your own PC to host this organization's workspaces." : "Ask an admin to register one."}
		</EmptyState>
	{:else}
		<div class="flex flex-col gap-[10px]" data-runner-list>
			{#each runners.runners as runner (runner.id)}
				<RunnerRow name={runner.name} kind={runner.kind} spec={runnerSpec(runner)} workspaces={runner.workspaceCount} online={runner.online}>
					{#snippet trailing()}
						{#if org.isAdmin && runner.kind === "org"}
							<Button variant="ghost" size="xs" onclick={() => (removing = runner)}>Remove</Button>
						{/if}
					{/snippet}
				</RunnerRow>
			{/each}
		</div>
	{/if}
</div>

{#if registerOpen}
	<Modal label="Register runner" width={560} onclose={() => (registerOpen = false)}>
		{#if !created}
			<DialogHeader title="Register runner" description="A runner is a machine with Docker that hosts workspaces: a server, a cloud VM or your own PC. It connects out to Horus; no inbound port is needed." />
			<DialogBody>
				<TextField label="Name" mono placeholder="northport-gpu-01" value={name} error={nameError} autofocus oninput={(v) => ((name = v), (nameError = null))} onenter={register} />
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" onclick={() => (registerOpen = false)}>Cancel</Button>
				<Button size="sm" loading={registering} onclick={register}>Create runner</Button>
			</DialogFooter>
		{:else}
			<DialogHeader title="Start {created.runner.name}" description="Run this on the machine, from a checkout of the Horus repository. The token is shown only now." />
			<DialogBody>
				<div class="flex flex-col gap-[8px]" data-runner-command>
					<code class="select-all whitespace-pre-wrap break-all rounded-[9px] border border-line bg-input p-[12px] font-mono text-[12px] leading-[1.6] text-fg">{created.command}
horus-runner start</code>
					<div class="flex items-center gap-[10px]">
						<Button variant="soft" size="sm" onclick={copyCommand}>Copy command</Button>
						<span class="text-[12px] text-fg-4">Or install it as a service: <span class="font-mono">sudo ./deploy/install-runner.sh</span> with the same <span class="font-mono">--api</span> and <span class="font-mono">--token</span>.</span>
					</div>
				</div>
				<div class="flex items-center gap-[9px] rounded-[9px] bg-input px-[12px] py-[10px] text-[12.5px]" data-runner-wait>
					<span class="h-[8px] w-[8px] flex-none rounded-full {createdOnline ? 'bg-green' : 'bg-amber'}"></span>
					<span class={createdOnline ? "text-fg" : "text-fg-3"}>{createdOnline ? "Connected. This runner can host workspaces now." : "Waiting for the runner to connect…"}</span>
				</div>
			</DialogBody>
			<DialogFooter>
				<Button variant="light" size="sm" onclick={() => (registerOpen = false)}>Done</Button>
			</DialogFooter>
		{/if}
	</Modal>
{/if}

{#if removing}
	<ConfirmDialog
		title={`Remove runner "${removing.name}"?`}
		body="The runner is disconnected and its token stops working. Files already on that machine are not deleted."
		confirmLabel="Remove runner"
		tone="danger"
		busy={removeBusy}
		onconfirm={confirmRemove}
		oncancel={() => (removing = null)}
	/>
{/if}
