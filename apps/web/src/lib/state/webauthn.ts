/**
 * Passkeys in the browser: `navigator.credentials` through `@simplewebauthn/browser`, which turns the API's JSON
 * options into the binary the browser wants and the browser's answer back into JSON.
 */
import {
	browserSupportsWebAuthn,
	startAuthentication,
	startRegistration,
	WebAuthnError,
	type PublicKeyCredentialCreationOptionsJSON,
	type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { desktopBlocksPasskeys } from "../desktop.ts";

/** Whether to offer passkeys here: a browser that has them, and not a Yard for desktop window whose engine lacks them. */
export function passkeysSupported(): boolean {
	return typeof window !== "undefined" && browserSupportsWebAuthn() && !desktopBlocksPasskeys();
}

/** Asks the browser (and the person) for a new passkey. Resolves to the answer the API verifies. */
export async function createPasskey(options: Record<string, unknown>): Promise<Record<string, unknown>> {
	return (await startRegistration({ optionsJSON: options as unknown as PublicKeyCredentialCreationOptionsJSON })) as unknown as Record<string, unknown>;
}

/** Asks the browser to sign with one of the person's passkeys. */
export async function usePasskey(options: Record<string, unknown>): Promise<Record<string, unknown>> {
	return (await startAuthentication({ optionsJSON: options as unknown as PublicKeyCredentialRequestOptionsJSON })) as unknown as Record<string, unknown>;
}

/** The person closed the prompt or let it time out: nothing to report as an error. */
export function passkeyCancelled(err: unknown): boolean {
	const name = err instanceof WebAuthnError ? (err.cause as { name?: string } | undefined)?.name : (err as { name?: string } | null)?.name;
	return name === "NotAllowedError" || name === "AbortError" || (err instanceof WebAuthnError && err.code === "ERROR_CEREMONY_ABORTED");
}

/** What went wrong with a passkey prompt, in plain words; null when the person simply closed it. */
export function passkeyErrorText(err: unknown, when: "create" | "use"): string | null {
	if (passkeyCancelled(err)) return null;
	if (err instanceof WebAuthnError) {
		if (err.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") return "This device already holds a passkey for your account.";
		if (err.code === "ERROR_INVALID_DOMAIN" || err.code === "ERROR_INVALID_RP_ID") return "Passkeys do not work on this address of Yard. Use the address your organization signs in at.";
	}
	return when === "create" ? "This browser could not make a passkey. Try again, or use another device." : "This browser could not use a passkey. Try again, or sign in with your password.";
}
