<script lang="ts">
	/* You → Security (O11), the SecurityTab port. Stateless: the system is `./security.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, Badge, Button, CodeInput, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Modal, QrCode, RecoveryCodes, Select, Skeleton, TextField } from "@yard/shared/ui";
	import { groupSecret } from "#lib/format/security.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import type { SecuritySystem } from "./security.svelte.ts";

	interface Props {
		system: SecuritySystem;
	}

	let { system }: Props = $props();
	const security = $derived(system.security);
	const user = $derived(system.user);

	const used = (iso: string | null) => (iso ? `last used ${relativeTime(iso)}` : "not used yet");

	onMount(system.mount);
</script>

{#if user}
	<div class="p-settings" data-you-section="security">
		<section class="p-setgroup" aria-labelledby="sec-password">
			<div class="p-setgroup-head"><h2 id="sec-password">Password</h2><span class="p-c3">Changing it signs out your other devices</span></div>
			<div class="p-setgroup-body">
				<form class="p-setting wide" onsubmit={system.changePassword}>
					<div class="sec-form">
						<TextField label="Current password" type="password" name="current-password" autocomplete="current-password" value={system.current} oninput={(v) => (system.current = v)} />
						<TextField label="New password" type="password" name="new-password" autocomplete="new-password" hint="At least 10 characters" value={system.next} oninput={(v) => (system.next = v)} />
						{#if system.tried && system.authError}<div class="p-field-error" role="alert">{system.authError}</div>{/if}
						<div class="sec-actions"><Button variant="primary" type="submit" size="sm" loading={system.changing && system.authBusy} disabled={!system.current || !system.next}>Change password</Button></div>
					</div>
				</form>
			</div>
		</section>

		<section class="p-setgroup" aria-labelledby="sec-2fa">
			<div class="p-setgroup-head"><h2 id="sec-2fa">Two-step sign-in</h2><span class="p-c3">After your password, a code from an app or a passkey</span></div>
			<div class="p-setgroup-body">
				<div class="p-setting" data-totp={security.totpOn ? "on" : security.setup ? "setup" : "off"}>
					<div class="p-setting-text">
						<span class="p-setting-label">Authenticator app {#if security.totpOn}<Badge tone="success">On</Badge>{/if}</span>
						<div class="p-setting-desc">
							{#if security.totpOn}
								A 6-digit code from the app. {security.recoveryLeft} {security.recoveryLeft === 1 ? "recovery code" : "recovery codes"} left
							{:else}
								A 6-digit code from 1Password, Google Authenticator or Authy
							{/if}
						</div>
					</div>
					<div class="p-setting-ctl">
						{#if security.totpOn}
							<Button size="sm" onclick={() => security.openDisable()}>Turn off</Button>
						{:else if !security.setup}
							<Button size="sm" loading={security.busy === "setup"} onclick={() => security.startSetup()}>Set up</Button>
						{/if}
					</div>
				</div>

				{#if security.setup}
					{@const setup = security.setup}
					<div class="p-setting wide" data-totp-setup>
						<div class="sec-setup">
							<QrCode modules={setup.qr} label="QR code to add Yard to an authenticator app" size={176} />
							<div class="sec-form">
								<ol class="sec-steps p-c2">
									<li>Scan the code with your authenticator app.</li>
									<li>Cannot scan it? Add an account by hand with this key: <code class="p-mono" data-totp-secret>{groupSecret(setup.secret)}</code> <Button variant="ghost" size="sm" onclick={system.copySecret}>Copy</Button></li>
									<li>Enter the 6-digit code the app shows.</li>
								</ol>
								<form
									class="sec-form"
									onsubmit={(event) => {
										event.preventDefault();
										system.enable(security.code);
									}}
								>
									<CodeInput label="Code from the authenticator app" value={security.code} error={security.errorFor("totp")} disabled={security.busy === "enable"} oninput={(v) => (security.code = v)} oncomplete={system.enable} />
									<div class="sec-actions">
										<Button variant="ghost" size="sm" disabled={security.busy === "enable"} onclick={() => security.cancelSetup()}>Cancel</Button>
										<Button variant="primary" type="submit" size="sm" loading={security.busy === "enable"} disabled={security.code.length !== 6}>Turn on</Button>
									</div>
								</form>
							</div>
						</div>
					</div>
				{:else if security.errorFor("totp")}
					<div class="p-setting wide"><Alert tone="danger" title="Two-step sign-in">{security.errorFor("totp")}</Alert></div>
				{/if}

				{#if security.recoveryCodes}
					<div class="p-setting wide"><RecoveryCodes codes={security.recoveryCodes} oncopy={system.copyCodes} ondownload={system.downloadCodes} ondone={() => security.dismissCodes()} /></div>
				{/if}

				<div class="p-setting" data-email-factor={security.emailOn ? "on" : security.emailSetup ? "setup" : "off"}>
					<div class="p-setting-text">
						<span class="p-setting-label">Email code backup {#if security.emailOn}<Badge tone="success">On</Badge>{/if}</span>
						<div class="p-setting-desc">
							{#if !security.emailVerified}
								Verify your email first
							{:else if !security.emailOn}
								Off: sign-in asks only for your passkey or app, with no way back in by email
							{:else}
								Sign-in can send a 6-digit code to {user.email} when your passkey or phone is not at hand
							{/if}
						</div>
					</div>
					<div class="p-setting-ctl">
						{#if security.emailOn}
							<Button size="sm" onclick={() => security.openEmailDisable()}>Turn off</Button>
						{:else if !security.emailSetup}
							<Button size="sm" loading={security.busy === "email-setup"} disabled={!security.emailVerified || (security.busy !== null && security.busy !== "email-setup")} onclick={() => security.startEmailSetup()}>Turn on</Button>
						{/if}
					</div>
				</div>
				{#if security.emailSetup}
					<form
						class="p-setting wide"
						data-email-setup
						onsubmit={(event) => {
							event.preventDefault();
							system.enableEmail(security.emailCode);
						}}
					>
						<div class="sec-form">
							<CodeInput label="Code from the email we just sent" value={security.emailCode} error={security.errorFor("email")} disabled={security.busy === "email-enable"} oninput={(v) => (security.emailCode = v)} oncomplete={system.enableEmail} />
							<div class="sec-actions">
								<Button variant="ghost" size="sm" disabled={security.busy === "email-enable"} onclick={() => security.cancelEmailSetup()}>Cancel</Button>
								<Button variant="ghost" size="sm" loading={security.busy === "email-setup"} disabled={security.busy === "email-enable"} onclick={() => security.startEmailSetup()}>Send a new code</Button>
								<Button variant="primary" type="submit" size="sm" loading={security.busy === "email-enable"} disabled={security.emailCode.length !== 6}>Turn on</Button>
							</div>
						</div>
					</form>
				{:else if security.errorFor("email")}
					<div class="p-setting wide"><Alert tone="danger" title="Email codes">{security.errorFor("email")}</Alert></div>
				{/if}

				{#if security.methods.length >= 2}
					<div class="p-setting" data-preferred-factor={security.preferred}>
						<div class="p-setting-text"><span class="p-setting-label">Default method</span><div class="p-setting-desc">What sign-in asks for first; the others stay available</div></div>
						<div class="p-setting-ctl"><Select size="sm" label="Default method" hideLabel value={security.preferred ?? ""} options={security.methods} disabled={security.busy !== null} error={security.errorFor("preferred")} onchange={system.choosePreferred} /></div>
					</div>
				{/if}
			</div>
		</section>

		<section class="p-setgroup" aria-labelledby="sec-passkeys">
			<div class="p-setgroup-head">
				<h2 id="sec-passkeys">Passkeys</h2>
				<span class="p-c3">Your fingerprint, face or a security key instead of a password</span>
				{#if security.supported && !security.naming}
					<Button class="p-ml-auto" size="sm" icon="plus" disabled={security.busy !== null} onclick={() => security.startNaming()}>Add a passkey</Button>
				{/if}
			</div>
			<div class="p-setgroup-body" data-passkey-list>
				{#if !security.supported}
					<div class="p-setting is-disabled"><div class="p-setting-text"><span class="p-setting-label">This browser cannot use passkeys</span><div class="p-setting-desc">Open Yard in a current browser to add one</div></div></div>
				{/if}
				{#if security.naming}
					<form
						class="p-setting"
						data-passkey-new
						onsubmit={(event) => {
							event.preventDefault();
							system.addPasskey();
						}}
					>
						<div class="p-setting-text"><span class="p-setting-label">New passkey</span><div class="p-setting-desc">Name it after the device; your browser asks you to confirm</div></div>
						<div class="p-setting-ctl sec-inline">
							<TextField size="sm" ariaLabel="Name it after the device" name="passkey-name" autocomplete="off" autofocus value={security.passkeyName} oninput={(v) => (security.passkeyName = v)} />
							<Button variant="ghost" size="sm" disabled={security.busy === "passkey"} onclick={() => security.cancelNaming()}>Cancel</Button>
							<Button variant="primary" type="submit" size="sm" loading={security.busy === "passkey"} disabled={!security.passkeyName.trim()}>Create</Button>
						</div>
					</form>
				{/if}
				{#if security.errorFor("passkeys")}<div class="p-setting wide"><Alert tone="danger" title="Passkeys">{security.errorFor("passkeys")}</Alert></div>{/if}
				{#if !security.passkeysLoaded}
					<div class="p-setting wide" aria-busy="true"><Skeleton width={200} /></div>
				{:else if security.passkeys.length === 0}
					<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">No passkeys yet</span><div class="p-setting-desc">Add one on each device you sign in from</div></div></div>
				{:else}
					{#each security.passkeys as passkey (passkey.id)}
						<div class="p-setting" data-passkey={passkey.name}>
							<div class="p-setting-text"><span class="p-setting-label">{passkey.name}</span><div class="p-setting-desc">Added {relativeTime(passkey.createdAt)}, {used(passkey.lastUsedAt)}</div></div>
							<div class="p-setting-ctl"><Button variant="ghost" size="sm" loading={security.busy === `remove:${passkey.id}`} disabled={security.busy !== null} onclick={() => (security.removing = passkey)}>Remove</Button></div>
						</div>
					{/each}
				{/if}
			</div>
		</section>
	</div>

	{#if security.disabling}
		<Modal width={440} label="Turn off the authenticator app" onclose={() => security.busy !== "disable" && security.closeDisable()}>
			<form
				class="contents"
				onsubmit={(event) => {
					event.preventDefault();
					system.disable();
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
					system.disableEmail();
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
			onconfirm={system.confirmRemove}
			oncancel={() => (security.removing = null)}
		/>
	{/if}
{/if}

<style>
	.sec-form {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
		flex: 1;
	}
	.sec-actions,
	.sec-inline {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
	}
	.sec-setup {
		display: flex;
		flex-wrap: wrap;
		gap: 16px;
	}
	.sec-steps {
		margin: 0;
		padding-left: 18px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
</style>
