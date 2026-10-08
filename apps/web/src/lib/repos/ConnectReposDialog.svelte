<script lang="ts">
	/*
	 * "Connect a repository" over a workspace page: the same steps as Settings → Repositories (the GitHub App, the
	 * person's GitHub account, connect or create), so a canvas with nothing to add does not have to be left.
	 */
	import { untrack } from "svelte";
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, Modal } from "@yard/shared/ui";
	import GithubAccount from "./GithubAccount.svelte";
	import { GithubState } from "#lib/state/github.svelte.ts";
	import { ReposState } from "#lib/state/repos.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import AddRepoPanel from "./AddRepoPanel.svelte";

	interface Props {
		orgId: string;
		orgName: string;
		/** Only admins may install the GitHub App. */
		isAdmin: boolean;
		/** Path GitHub sends the browser back to: this page, with the dialog open. */
		next: string;
		onclose: () => void;
	}

	let { orgId, orgName, isAdmin, next, onclose }: Props = $props();

	const github = new GithubState(() => orgId);
	const repos = new ReposState(() => orgId);

	$effect(() => {
		if (!orgId) return;
		untrack(() => {
			void github.load();
			void repos.load();
		});
		return () => repos.dispose();
	});

	// What can be connected depends on who is connected: read it once that is known, and again when it changes.
	$effect(() => {
		const me = github.me;
		if (!me) return;
		untrack(() => (me.connected && me.usable !== false ? void repos.loadAvailable() : repos.markUnconnected()));
	});

	const needsApp = $derived(!!github.status?.configured && github.installations.length === 0);
	const connected = $derived(repos.repos.length);

	async function install() {
		if (!(await github.install(next))) toasts.show(github.error ?? "Could not reach GitHub", "error");
	}

	async function reconnect() {
		if (!(await github.connect(next))) toasts.show(github.error ?? "Could not reach GitHub", "error");
	}
</script>

<Modal width={560} height={620} sheet label="Connect a repository" {onclose}>
	<DialogHeader title="Connect a repository" description="Repositories connected to {orgName} can be added to any of its canvases." />
	<DialogBody class="flex-1 gap-[14px] py-[10px]">
		{#if github.error && !github.status}
			<Banner tone="red">
				{github.error}
				{#snippet action()}<Button variant="secondary" size="sm" onclick={() => github.load()}>Try again</Button>{/snippet}
			</Banner>
		{:else if needsApp}
			<div data-connect-install>
				<Banner tone="info">
					{isAdmin ? "Install the GitHub App on the account that owns your repositories to choose which ones Yard can see." : "The GitHub App is not installed for this organization yet. Ask an admin to install it."}
					{#snippet action()}
						{#if isAdmin}<Button variant="primary" size="sm" loading={github.busy === "install"} onclick={install}>Install GitHub App</Button>{/if}
					{/snippet}
				</Banner>
			</div>
		{/if}
		{#if github.me && !github.usable}
			<GithubAccount {github} {next} />
		{/if}
		<AddRepoPanel {github} {repos} onreconnect={reconnect} />
	</DialogBody>
	<DialogFooter justify="between">
		<span class="text-small text-fg-muted">{connected === 0 ? "Nothing connected yet" : `${connected} connected`}</span>
		<Button variant="secondary" size="sm" onclick={onclose}>Done</Button>
	</DialogFooter>
</Modal>
