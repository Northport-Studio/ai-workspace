<script lang="ts">
	import { onMount } from "svelte";
	import { Banner, Button, CodeInput, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Modal, Pill, QrCode, RecoveryCodes, Select, SettingsHeading, SettingsListRow, Skeleton, TextField } from "@yard/shared/ui";
	import { auth, type PrimaryFactor } from "#lib/state/auth.svelte.ts";
	import { copyText } from "#lib/state/nav.ts";
	import { groupSecret, SecurityState } from "#lib/state/security.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const security = new SecurityState();
	const user = $derived(auth.user);

	let current = $state("");
	let next = $state("");
	let changing = $state(false);
	/** The password form was sent: `auth.error` is its answer. */
	let tried = $state(false);
	auth.clearError();

	onMount(() => void security.loadPasskeys());

	async function changePassword(event: SubmitEvent) {
		event.preventDefault();
		if (auth.busy) return;
		changing = true;
		tried = true;
		const ok = await auth.changePassword(current, next);
		changing = false;
		if (ok) {
			current = "";
			next = "";
			toasts.show("Password changed. Other devices were signed out.");
		}
	}

	async function enable(code: string) {
		if (await security.enable(code)) toasts.show("Two-step sign-in is on");
	}

	async function disable() {
		if (await security.disable()) toasts.show("The authenticator app is turned off");
	}

	async function enableEmail(code: string) {
		if (await security.enableEmail(code)) toasts.show("Email codes are back on as a backup");
	}

	async function disableEmail() {
		if (await security.disableEmail()) toasts.show("Email codes are turned off");
	}

	async function choosePreferred(value: string) {
		const method = value as PrimaryFactor;
		if (method === security.preferred) return;
		if (await security.setPreferred(method)) toasts.show(`Sign-in now starts with: ${security.methods.find((m) => m.value === method)?.label.toLowerCase()}`);
	}

	async function copyCodes() {
		if (security.recoveryCodes && (await copyText(security.recoveryCodes.join("\n")))) toasts.show("Recovery codes copied");
		else toasts.show("Copy failed. Select the codes and copy them by hand.", "error");
	}

	function downloadCodes() {
		const codes = security.recoveryCodes;
		if (!codes) return;
		const text = `Yard recovery codes for ${user?.email ?? "your account"}\nEach code signs you in once.\n\n${codes.join("\n")}\n`;
		const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
		const link = Object.assign(document.createElement("a"), { href: url, download: "yard-recovery-codes.txt" });
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	async function copySecret() {
		if (security.setup && (await copyText(security.setup.secret))) toasts.show("Key copied");
	}

	async function addPasskey() {
		if (await security.addPasskey()) toasts.show("Passkey added");
	}

	async function confirmRemove() {
		const passkey = security.removing;
		if (passkey && (await security.removePasskey(passkey))) toasts.show(`Removed ${passkey.name}`);
	}

	const used = (iso: string | null) => (iso ? `last used ${relativeTime(iso)}` : "not used yet");
</script>

<svelte:head><title>Security · Account · Yard</title></svelte:head>

{#if user}
	<div class="contents" data-account-section="security">
		<SettingsHeading first title="Password" description="Changing your password signs out your other devices." />
		<form class="flex flex-col gap-[14px] rounded-panel border border-line bg-surface p-[16px]" onsubmit={changePassword}>
			<TextField label="Current password" type="password" name="current-password" autocomplete="current-password" value={current} oninput={(v) => (current = v)} />
			<TextField label="New password" type="password" name="new-password" autocomplete="new-password" hint="At least 10 characters" value={next} oninput={(v) => (next = v)} />
			{#if tried && auth.error}<p class="m-0 text-small text-danger-text" role="alert">{auth.error}</p>{/if}
			<div class="flex justify-end">
				<Button variant="primary" type="submit" size="sm" loading={changing && auth.busy} disabled={!current || !next}>Change password</Button>
			</div>
		</form>

		<SettingsHeading title="Two-step sign-in" description="Optional. After your password, Yard also asks for a code from an authenticator app or for one of your passkeys. A code sent to your email works as a backup for either." />
		<div class="flex flex-col gap-[14px] rounded-panel border border-line bg-surface p-[16px]" data-totp={security.totpOn ? "on" : security.setup ? "setup" : "off"}>
			<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[10px]">
				<div class="flex min-w-[200px] flex-1 flex-col gap-[3px]">
					<span class="flex items-center gap-[8px] text-small font-medium">
						Authenticator app
						{#if security.totpOn}<Pill tone="green">on</Pill>{/if}
					</span>
					<span class="text-small text-fg-muted">
						{#if security.totpOn}
							Sign-in asks for a 6-digit code from the app. {security.recoveryLeft} {security.recoveryLeft === 1 ? "recovery code" : "recovery codes"} left.
						{:else}
							A 6-digit code from an app such as 1Password, Google Authenticator or Authy, on top of your password.
						{/if}
					</span>
				</div>
				{#if security.totpOn}
					<Button variant="secondary" size="sm" onclick={() => security.openDisable()}>Turn off</Button>
				{:else if !security.setup}
					<Button variant="primary" size="sm" loading={security.busy === "setup"} onclick={() => security.startSetup()}>Set up</Button>
				{/if}
			</div>

			{#if security.setup}
				{@const setup = security.setup}
				<div class="flex flex-col gap-[16px] border-t border-line pt-[14px] min-[620px]:flex-row" data-totp-setup>
					<QrCode modules={setup.qr} label="QR code to add Yard to an authenticator app" size={176} />
					<div class="flex min-w-0 flex-1 flex-col gap-[12px]">
						<ol class="m-0 flex list-decimal flex-col gap-[6px] pl-[18px] text-small text-fg-muted">
							<li>Scan the code with your authenticator app.</li>
							<li>
								Cannot scan it? Add an account by hand with this key:
								<span class="mt-[4px] flex flex-wrap items-center gap-[6px]">
									<code class="select-all break-all rounded-control bg-bg px-[8px] py-[4px] font-mono text-small text-fg" data-totp-secret>{groupSecret(setup.secret)}</code>
									<Button variant="ghost" size="sm" onclick={copySecret}>Copy</Button>
								</span>
							</li>
							<li>Enter the 6-digit code the app shows.</li>
						</ol>
						<form
							class="flex flex-col gap-[10px]"
							onsubmit={(event) => {
								event.preventDefault();
								enable(security.code);
							}}
						>
							<CodeInput label="Code from the authenticator app" value={security.code} error={security.errorFor("totp")} disabled={security.busy === "enable"} oninput={(v) => (security.code = v)} oncomplete={enable} />
							<div class="flex flex-wrap gap-[8px]">
								<Button variant="primary" type="submit" size="sm" loading={security.busy === "enable"} disabled={security.code.length !== 6}>Turn on</Button>
								<Button variant="ghost" size="sm" disabled={security.busy === "enable"} onclick={() => security.cancelSetup()}>Cancel</Button>
							</div>
						</form>
					</div>
				</div>
			{:else if security.errorFor("totp")}
				<Banner tone="red">{security.errorFor("totp")}</Banner>
			{/if}

			{#if security.recoveryCodes}
				<RecoveryCodes codes={security.recoveryCodes} oncopy={copyCodes} ondownload={downloadCodes} ondone={() => security.dismissCodes()} />
			{/if}
		</div>

		<div class="flex flex-col gap-[14px] rounded-panel border border-line bg-surface p-[16px]">
			<div class="flex flex-col gap-[14px]" data-email-factor={security.emailOn ? "on" : security.emailSetup ? "setup" : "off"}>
				<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[10px]">
					<div class="flex min-w-[200px] flex-1 flex-col gap-[3px]">
						<span class="flex items-center gap-[8px] text-small font-medium">
							Email code backup
							{#if security.emailOn}<Pill tone="green">on</Pill>{/if}
						</span>
						<span class="text-small text-fg-muted">
							{#if !security.emailVerified}
								Verify your email first.
							{:else if !security.emailOn}
								Off. Sign-in asks only for your passkey or authenticator app, with no way back in by email.
							{:else if security.hasSecondStep}
								If your passkey or phone is not at hand, sign-in can send a 6-digit code to <span class="break-all text-fg-muted">{user.email}</span> instead.
							{:else}
								Once you add a passkey or an authenticator app, sign-in can also send a 6-digit code to <span class="break-all text-fg-muted">{user.email}</span>, so a lost device does not lock you out.
							{/if}
						</span>
					</div>
					{#if security.emailOn}
						<Button variant="secondary" size="sm" onclick={() => security.openEmailDisable()}>Turn off</Button>
					{:else if !security.emailSetup}
						<Button variant="primary" size="sm" loading={security.busy === "email-setup"} disabled={!security.emailVerified || (security.busy !== null && security.busy !== "email-setup")} onclick={() => security.startEmailSetup()}>Turn on</Button>
					{/if}
				</div>

				{#if security.emailSetup}
					<form
						class="flex flex-col gap-[10px]"
						data-email-setup
						onsubmit={(event) => {
							event.preventDefault();
							enableEmail(security.emailCode);
						}}
					>
						<CodeInput label="Code from the email we just sent" value={security.emailCode} error={security.errorFor("email")} disabled={security.busy === "email-enable"} oninput={(v) => (security.emailCode = v)} oncomplete={enableEmail} />
						<div class="flex flex-wrap gap-[8px]">
							<Button variant="primary" type="submit" size="sm" loading={security.busy === "email-enable"} disabled={security.emailCode.length !== 6}>Turn on</Button>
							<Button variant="ghost" size="sm" loading={security.busy === "email-setup"} disabled={security.busy === "email-enable"} onclick={() => security.startEmailSetup()}>Send a new code</Button>
							<Button variant="ghost" size="sm" disabled={security.busy === "email-enable"} onclick={() => security.cancelEmailSetup()}>Cancel</Button>
						</div>
					</form>
				{:else if security.errorFor("email")}
					<Banner tone="red">{security.errorFor("email")}</Banner>
				{/if}
			</div>

			{#if security.methods.length >= 2}
				<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[10px] border-t border-line pt-[14px]" data-preferred-factor={security.preferred}>
					<div class="flex min-w-[200px] flex-1 flex-col gap-[3px]">
						<span class="text-small font-medium">Default method</span>
						<span class="text-small text-fg-muted">What sign-in asks for first. The others stay available as other ways to sign in.</span>
					</div>
					<Select size="sm" label="Default method" hideLabel value={security.preferred ?? ""} options={security.methods} disabled={security.busy !== null} onchange={choosePreferred} />
				</div>
				{#if security.errorFor("preferred")}<Banner tone="red">{security.errorFor("preferred")}</Banner>{/if}
			{/if}
		</div>

		<SettingsHeading title="Passkeys" description="Sign in with your fingerprint, face or a security key instead of typing your password. A passkey stays on your device; Yard only keeps a public key.">
			{#snippet aside()}
				{#if security.supported && !security.naming}
					<Button variant="secondary" size="sm" disabled={security.busy !== null} onclick={() => security.startNaming()}>Add a passkey</Button>
				{/if}
			{/snippet}
		</SettingsHeading>
		{#if !security.supported}
			<Banner tone="info">This browser cannot use passkeys. Open Yard in a current browser to add one.</Banner>
		{/if}
		{#if security.naming}
			<form
				class="flex flex-col gap-[10px] rounded-panel border border-line bg-surface p-[14px]"
				data-passkey-new
				onsubmit={(event) => {
					event.preventDefault();
					addPasskey();
				}}
			>
				<div class="flex flex-wrap items-start gap-[8px]">
					<TextField class="min-w-[200px] flex-1" size="sm" label="Name it after the device" name="passkey-name" autocomplete="off" autofocus value={security.passkeyName} oninput={(v) => (security.passkeyName = v)} />
				</div>
				<div class="flex flex-wrap items-center gap-[8px]">
					<Button variant="primary" type="submit" size="sm" loading={security.busy === "passkey"} disabled={!security.passkeyName.trim()}>Create passkey</Button>
					<Button variant="ghost" size="sm" disabled={security.busy === "passkey"} onclick={() => security.cancelNaming()}>Cancel</Button>
					<span class="min-w-[180px] flex-1 text-small text-fg-muted">Your browser asks you to confirm with your device.</span>
				</div>
			</form>
		{/if}
		{#if security.errorFor("passkeys")}<Banner tone="red">{security.errorFor("passkeys")}</Banner>{/if}
		{#if !security.passkeysLoaded}
			<div class="flex flex-col gap-[9px] rounded-panel border border-line bg-surface px-[15px] py-[15px]" aria-busy="true" aria-label="Loading">
				<Skeleton width={130} />
				<Skeleton width={200} />
			</div>
		{:else if security.passkeys.length === 0}
			<div data-passkey-list>
				<EmptyState class="rounded-panel! p-[16px]! text-small!" title="No passkeys yet">Add one on each device you sign in from.</EmptyState>
			</div>
		{:else}
			<div class="flex flex-col gap-[6px]" data-passkey-list>
				{#each security.passkeys as passkey (passkey.id)}
					<div data-passkey={passkey.name}>
						<SettingsListRow title={passkey.name} meta="Added {relativeTime(passkey.createdAt)} · {used(passkey.lastUsedAt)}" busy={security.busy === `remove:${passkey.id}`}>
							{#snippet actions()}<Button variant="ghost" size="sm" disabled={security.busy !== null} onclick={() => (security.removing = passkey)}>Remove</Button>{/snippet}
						</SettingsListRow>
					</div>
				{/each}
			</div>
		{/if}
	</div>

	{#if security.disabling}
		<Modal width={440} label="Turn off the authenticator app" onclose={() => security.busy !== "disable" && security.closeDisable()}>
			<form
				class="contents"
				onsubmit={(event) => {
					event.preventDefault();
					disable();
				}}
			>
				<DialogHeader title="Turn off the authenticator app?" description="Sign-in then asks only for your password{security.passkeys.length ? ' or a passkey' : ''}. Enter a code from the app, or a recovery code, to confirm." />
				<DialogBody>
					<TextField label="Code" name="disable-code" autocomplete="one-time-code" mono autofocus error={security.errorFor("disable")} value={security.disableCode} oninput={(v) => (security.disableCode = v)} />
				</DialogBody>
				<DialogFooter>
					<Button variant="ghost" size="sm" disabled={security.busy === "disable"} onclick={() => security.closeDisable()}>Cancel</Button>
					<Button type="submit" variant="danger" size="sm" loading={security.busy === "disable"} disabled={security.disableCode.trim().length < 6}>Turn off</Button>
				</DialogFooter>
			</form>
		</Modal>
	{/if}

	{#if security.emailDisabling}
		<Modal width={440} label="Turn off email codes" onclose={() => security.busy !== "email-disable" && security.closeEmailDisable()}>
			<form
				class="contents"
				onsubmit={(event) => {
					event.preventDefault();
					disableEmail();
				}}
			>
				<DialogHeader title="Turn off email codes?" description="Sign-in can then no longer send a code to your email. If you lose your passkey or phone, only a recovery code gets you back in. Enter your password to confirm." />
				<DialogBody>
					<TextField label="Password" type="password" name="email-disable-password" autocomplete="current-password" autofocus error={security.errorFor("email-disable")} value={security.emailPassword} oninput={(v) => (security.emailPassword = v)} />
				</DialogBody>
				<DialogFooter>
					<Button variant="ghost" size="sm" disabled={security.busy === "email-disable"} onclick={() => security.closeEmailDisable()}>Cancel</Button>
					<Button type="submit" variant="danger" size="sm" loading={security.busy === "email-disable"} disabled={!security.emailPassword}>Turn off</Button>
				</DialogFooter>
			</form>
		</Modal>
	{/if}

	{#if security.removing}
		<ConfirmDialog
			tone="danger"
			title={`Remove ${security.removing.name}?`}
			body="You can no longer sign in with this passkey. It stays on the device until you delete it there."
			confirmLabel="Remove"
			busy={security.busy === `remove:${security.removing.id}`}
			onconfirm={confirmRemove}
			oncancel={() => (security.removing = null)}
		/>
	{/if}
{/if}
