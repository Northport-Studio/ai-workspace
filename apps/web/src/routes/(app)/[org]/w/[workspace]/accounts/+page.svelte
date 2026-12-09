<script lang="ts">
	/* AI accounts: the person's agent accounts with what each has left, and the chats waiting for a limit (lib/accounts). */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import AccountsPage from "#lib/accounts/AccountsPage.svelte";
	import { AccountsState } from "#lib/accounts/accounts.svelte.ts";
	import { copyText } from "#lib/format/nav.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => untrack(() => session.setView("accounts")));

	// svelte-ignore state_referenced_locally
	const accounts = new AccountsState({ workspaceId: workspace.id, base, toast: (text, tone) => session.toast(text, tone) });
	$effect(() => untrack(() => accounts.start()));

	async function copy(text: string) {
		if (await copyText(text)) session.toast("Code copied");
		else session.toast("Copy failed. Select the code and copy it by hand.", "error");
	}
</script>

<svelte:head><title>AI accounts · {workspace.name} · Yard</title></svelte:head>

<AccountsPage {accounts} runnersHref={`/${page.params.org}/runners`} oncopy={(text) => void copy(text)} />
