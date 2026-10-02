<script lang="ts">
	import { onMount, tick } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { AgentAccountRow, AgentAddPanel, AgentLoginPanel, Banner, Button, ConfirmDialog, DialogBody, DialogHeader, EmptyState, Menu, MenuItem, Modal, Pill, SettingRow, Skeleton, TextField } from "@yard/shared/ui";
	import { type AgentAccount, AgentAccountsState, API_KEY_HINT } from "#lib/state/agent-accounts.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { githubResultText, GithubState } from "#lib/state/github.svelte.ts";
	import { copyText, LAST_ORG_KEY } from "#lib/state/nav.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import GithubAccount from "../GithubAccount.svelte";

	const user = $derived(auth.user);
	const github = new GithubState();
	const agents = new AgentAccountsState();

	let addAnchor = $state<HTMLElement | null>(null);
	let addOpen = $state(false);
	let removing = $state<AgentAccount | null>(null);
	let removeBusy = $state(false);

	/** The Runners page of the org that was open last: a sign-in needs one of its runners. */
	const runnersHref = $derived.by(() => {
		const last = typeof localStorage === "undefined" ? null : localStorage.getItem(LAST_ORG_KEY);
		const slug = auth.orgs.find((o) => o.slug === last)?.slug ?? auth.orgs[0]?.slug;
		return slug ? `/${slug}/runners` : "/app";
	});

	onMount(() => {
		void github.loadMe();
		void agents.load().then(async () => {
			// The page grew after the browser first looked for `#agents`: go there again.
			await tick();
			if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
		});
		// GitHub sends the browser back here with `?github=connected|failed`.
		const result = page.url.searchParams.get("github");
		if (result) {
			const message = githubResultText(result);
			if (message) toasts.show(message.text, message.tone);
			void goto("/account#github", { replaceState: true });
		}
		return () => agents.dispose();
	});

	async function signedIn() {
		const name = agents.loginAgentName;
		await agents.cancel();
		toasts.show(`Signed in to ${name}`);
	}

	/** The key is sent and forgotten; what is said afterwards names the agent, never the key. */
	async function submitKey() {
		const replacing = agents.adding?.replace;
		const account = await agents.submitKey();
		if (account) toasts.show(replacing ? `Replaced the key of ${account.label}` : `${agents.agentName(account.provider)} now has an API key`);
	}

	async function useAccount(account: AgentAccount) {
		if (await agents.setActive(account.id)) toasts.show(`${agents.agentName(account.provider)} now runs as ${account.label}`);
		else toasts.show(agents.error ?? "Could not switch accounts", "error");
	}

	async function confirmRemove() {
		const account = removing;
		if (!account || removeBusy) return;
		removeBusy = true;
		const ok = await agents.remove(account.id);
		removeBusy = false;
		if (ok) {
			removing = null;
			toasts.show(`Removed ${account.label}`);
		} else toasts.show(agents.error ?? "Could not remove the account", "error");
	}

	async function copyUserCode(text: string) {
		if (await copyText(text)) toasts.show("Code copied");
		else toasts.show("Copy failed. Select the code and copy it by hand.", "error");
	}

	let name = $state(auth.user?.name ?? "");
	let current = $state("");
	let next = $state("");
	/** Which form was submitted last: its button spins and it shows `auth.error`. */
	let active = $state<"profile" | "password" | "signout" | null>(null);

	auth.clearError();

	async function saveProfile(event: SubmitEvent) {
		event.preventDefault();
		if (auth.busy || !name.trim()) return;
		active = "profile";
		if (await auth.updateProfile(name.trim())) {
			name = auth.user?.name ?? name;
			toasts.show("Profile saved");
		}
	}

	async function changePassword(event: SubmitEvent) {
		event.preventDefault();
		if (auth.busy) return;
		active = "password";
		if (await auth.changePassword(current, next)) {
			current = "";
			next = "";
			toasts.show("Password changed. Other devices were signed out.");
		}
	}

	async function signOut() {
		if (auth.busy) return;
		active = "signout";
		if (await auth.signOut()) await goto("/signin");
	}
</script>

<svelte:head><title>Account · Yard</title></svelte:head>

<div class="min-h-screen bg-bg text-fg">
	<div class="mx-auto flex max-w-[600px] flex-col gap-[14px] px-[16px] pb-[60px] pt-[24px] md:pt-[36px]" data-page="account">
		<a href="/app" class="self-start text-[13px] text-fg-3 hover:text-fg">← Back to app</a>
		<h1 class="m-0 text-[28px] font-semibold leading-[normal] tracking-[-.02em]">Account</h1>

		{#if user}
			<h2 class="m-0 mt-[10px] text-[18px] font-semibold leading-[normal]">Profile</h2>
			<form class="flex flex-col gap-[14px] rounded-[12px] border border-line bg-surface-2 p-[16px]" onsubmit={saveProfile}>
				<TextField label="Name" name="name" autocomplete="name" value={name} oninput={(v) => (name = v)} />
				<TextField label="Email" type="email" name="email" autocomplete="email" disabled value={user.email} />
				<div class="-mt-[6px] flex flex-wrap items-center gap-[8px] text-[12px] text-fg-4">
					{#if user.emailVerified}
						<Pill tone="green">verified</Pill>
						<span>This address is confirmed.</span>
					{:else}
						<Pill tone="amber">unverified</Pill>
						<a href="/verify?next=%2Faccount">Verify email</a>
					{/if}
				</div>
				{#if active === "profile" && auth.error}<p class="m-0 text-[12.5px] leading-[1.45] text-red-text" role="alert">{auth.error}</p>{/if}
				<div class="flex justify-end">
					<Button type="submit" size="sm" loading={active === "profile" && auth.busy} disabled={!name.trim() || name.trim() === user.name}>Save</Button>
				</div>
			</form>

			<h2 class="m-0 mt-[14px] text-[18px] font-semibold leading-[normal]">Password</h2>
			<form class="flex flex-col gap-[14px] rounded-[12px] border border-line bg-surface-2 p-[16px]" onsubmit={changePassword}>
				<TextField label="Current password" type="password" name="current-password" autocomplete="current-password" value={current} oninput={(v) => (current = v)} />
				<TextField label="New password" type="password" name="new-password" autocomplete="new-password" hint="At least 10 characters" value={next} oninput={(v) => (next = v)} />
				{#if active === "password" && auth.error}<p class="m-0 text-[12.5px] leading-[1.45] text-red-text" role="alert">{auth.error}</p>{/if}
				<div class="flex flex-wrap items-center justify-between gap-[10px]">
					<span class="text-[12px] text-fg-5">Changing your password signs out your other devices.</span>
					<Button type="submit" size="sm" loading={active === "password" && auth.busy} disabled={!current || !next}>Change password</Button>
				</div>
			</form>

			<h2 id="github" class="m-0 mt-[14px] scroll-mt-[20px] text-[18px] font-semibold leading-[normal]">GitHub</h2>
			<p class="m-0 -mt-[8px] text-[13px] leading-[1.5] text-fg-3">Commits, pushes and pull requests are made as you.</p>
			{#if github.error && !github.me}
				<Banner tone="red">
					{github.error}
					{#snippet action()}<Button variant="outline" size="xs" onclick={() => github.loadMe()}>Try again</Button>{/snippet}
				</Banner>
			{:else}
				<GithubAccount {github} next="/account" />
			{/if}

			<div class="mt-[14px] flex min-h-[30px] items-center gap-[10px]">
				<h2 id="agents" class="m-0 min-w-0 flex-1 scroll-mt-[20px] text-[18px] font-semibold leading-[normal]">Agents</h2>
				{#if agents.loaded && agents.catalog.length > 0}
					<div bind:this={addAnchor} class="flex-none">
						<Button variant="outline" size="sm" disabled={agents.busy} onclick={() => (addOpen = !addOpen)}>Add agent</Button>
					</div>
				{/if}
			</div>
			<p class="m-0 -mt-[8px] text-[13px] leading-[1.5] text-fg-3">The coding agents that work for you. Each runs with your own account, inside containers.</p>
			{#if addOpen}
				<Menu anchor={addAnchor} placement="bottom-end" width={220} label="Add agent" onclose={() => (addOpen = false)}>
					{#each agents.catalog as agent (agent.provider)}
						<MenuItem onselect={() => agents.startAdd(agent.provider)}>{agent.name}</MenuItem>
					{/each}
				</Menu>
			{/if}
			{#if agents.error && !agents.login && !agents.adding}
				<Banner tone="red">
					{agents.error}
					{#snippet action()}{#if !agents.loaded || agents.catalog.length === 0}<Button variant="outline" size="xs" onclick={() => agents.load()}>Try again</Button>{/if}{/snippet}
				</Banner>
			{/if}
			{#if !agents.loaded}
				<div class="flex flex-col gap-[9px] rounded-[12px] border border-line bg-surface-2 px-[15px] py-[15px]" aria-busy="true" aria-label="Loading">
					<Skeleton width={130} />
					<Skeleton width={200} />
				</div>
			{:else if agents.accounts.length === 0}
				<div data-agent-list>
					<EmptyState class="rounded-[12px]! p-[16px]! text-[13px]!" title="No agents connected">Add Claude Code, Codex or Cursor: sign in once, or paste an API key. Chats and projects then run with your account.</EmptyState>
				</div>
			{:else}
				<ul class="m-0 flex list-none flex-col rounded-[12px] border border-line bg-surface-2 px-[13px] py-[2px]" data-agent-list>
					{#each agents.accounts as account, i (account.id)}
						<li class={i > 0 ? "border-t border-line-dim" : ""}>
							<AgentAccountRow
								agentName={agents.agentName(account.provider)}
								label={account.label}
								status={account.status}
								auth={account.auth}
								active={account.isActive}
								busy={agents.busy}
								onsignin={() => agents.signIn(account.id)}
								onreplace={() => agents.startReplace(account)}
								onuse={() => useAccount(account)}
								onremove={() => (removing = account)}
							/>
						</li>
					{/each}
				</ul>
			{/if}

			<h2 class="m-0 mt-[14px] text-[18px] font-semibold leading-[normal]">Session</h2>
			<SettingRow label="Sign out" description="Ends the session on this device.">
				<Button variant="outline" size="sm" loading={active === "signout" && auth.busy} onclick={signOut}>Sign out</Button>
			</SettingRow>
		{/if}
	</div>
</div>

{#if agents.login}
	<Modal label="Sign in to {agents.loginAgentName}" width={480} onclose={() => agents.cancel()}>
		<DialogHeader title="Sign in to {agents.loginAgentName}" description="The agent's own sign-in runs on one of your runners. Nothing is typed into Yard except the code." />
		<DialogBody>
			<div class="pb-[8px] pt-[6px]">
				<AgentLoginPanel
					agentName={agents.loginAgentName}
					state={agents.login}
					code={agents.code}
					stale={agents.stale}
					busy={agents.busy}
					runnersHref={agents.needsRunner ? runnersHref : undefined}
					oncodechange={(v) => agents.setCode(v)}
					onsubmit={() => agents.submitCode()}
					onrestart={() => agents.login && agents.signIn(agents.login.accountId)}
					oncancel={() => agents.cancel()}
					ondone={signedIn}
					oncopy={copyUserCode}
				/>
			</div>
		</DialogBody>
	</Modal>
{/if}

{#if agents.adding}
	{@const adding = agents.adding}
	{@const agentName = agents.agentName(adding.provider)}
	{@const title = adding.replace ? `Replace the key of ${adding.replace.label}` : `Add ${agentName}`}
	<Modal label={title} width={adding.replace ? 440 : 580} onclose={() => agents.cancelAdd()}>
		<DialogHeader {title} description={adding.replace ? "The new key takes the old one's place. The old key is deleted from Yard." : "Sign in with your account, or let it run on an API key."} />
		<DialogBody>
			<div class="pb-[8px] pt-[6px]">
				<AgentAddPanel
					{agentName}
					keyHint={API_KEY_HINT[adding.provider] ?? ""}
					apiKey={agents.apiKey}
					error={agents.keyError}
					busy={agents.busy}
					oninput={(v) => agents.setApiKey(v)}
					onsubmit={submitKey}
					onsignin={adding.replace ? undefined : () => agents.signInInstead()}
					oncancel={() => agents.cancelAdd()}
				/>
			</div>
		</DialogBody>
	</Modal>
{/if}

{#if removing}
	<ConfirmDialog
		tone="danger"
		title={`Remove ${removing.label}?`}
		body={`Yard deletes the stored ${removing.auth === "api_key" ? "key" : "sign-in"} for ${agents.agentName(removing.provider)}. Chats and projects can no longer run with this account until you add it again.`}
		confirmLabel="Remove"
		busy={removeBusy}
		onconfirm={confirmRemove}
		oncancel={() => (removing = null)}
	/>
{/if}
