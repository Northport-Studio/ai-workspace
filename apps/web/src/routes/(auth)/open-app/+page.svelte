<script lang="ts">
	/*
	 * Opens a hosted app (A70): what its address needs comes first. An org app signs this browser in to the app's
	 * host (a signed-out visitor signs in to Yard first); a password app asks for its password unless the visitor
	 * is a member; a link app goes straight on. In the public `(auth)` group, framed by its layout's `AuthFrame`.
	 */
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { Alert, Button, Icon, Spinner, TextField } from "@yard/shared/ui";
	import { OpenAppState } from "#lib/apps/open-app.svelte.ts";

	const opener = new OpenAppState(page.url.searchParams.get("url") ?? "");
	onMount(() => void opener.open());

	function submit(event: SubmitEvent) {
		event.preventDefault();
		void opener.unlock();
	}
</script>

<svelte:head><title>{opener.title ? `${opener.title} · Yard` : "Opening app · Yard"}</title></svelte:head>

<div class="p-vstack gap-3" data-page="open-app" data-open-app-state={opener.phase}>
	{#if opener.phase === "password"}
		<h1><Icon name="lock" size={18} /> {opener.title ?? "This app"} needs a password</h1>
		<p class="auth-small p-mono break-all">{opener.host}</p>
		<form class="p-vstack gap-3" onsubmit={submit}>
			<TextField label="Password" type="password" name="app-password" autocomplete="current-password" size="lg" inset={false} autofocus error={opener.error} value={opener.password} oninput={(v) => opener.setPassword(v)} />
			<Button size="lg" variant="primary" type="submit" full loading={opener.busy} disabled={!opener.password} data-open-app-unlock>Open the app</Button>
		</form>
		<p class="auth-small">A member of its org? <a class="p-link" href="/signin?next={encodeURIComponent(page.url.pathname + page.url.search)}">Sign in to Yard</a> instead.</p>
	{:else if opener.phase === "error"}
		<h1>The app could not be opened</h1>
		<p class="auth-small p-mono break-all">{opener.url}</p>
		<Alert tone="danger" title={opener.error ?? "The app could not be opened."} />
		<Button variant="secondary" size="lg" full href="/">Go back to Yard</Button>
	{:else}
		<h1>{opener.title ? `Opening ${opener.title}…` : "Opening the app…"}</h1>
		<p class="auth-small p-mono break-all">{opener.host}</p>
		<div class="p-hstack auth-small gap-2"><Spinner />{opener.access === "link" ? "Going to the app" : "Signing you in to the app's host"}</div>
	{/if}
</div>
{#if opener.phase !== "password"}
	<p class="auth-small">Nothing happening? <a class="p-link" href="/download">Download the Yard app</a></p>
{/if}
