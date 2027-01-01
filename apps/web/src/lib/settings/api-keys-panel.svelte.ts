/** The API keys panel's own words and its Copy: what `ApiKeysPanel` draws over `ApiKeysState`. */
import { SCOPE_INFO } from "#lib/format/api-keys.ts";
import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
import type { ApiKey, ApiKeysState } from "#lib/state/api-keys.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { relativeTime } from "#lib/workspace/time.ts";

export function apiKeysPanel(props: () => { keys: ApiKeysState; kind: "personal" | "organization" }) {
	const meta = (key: ApiKey) =>
		[
			key.prefix + "…",
			key.scopes.map((s) => SCOPE_INFO[s].label.toLowerCase()).join(", "),
			key.role ? `as ${key.role}` : null,
			props().kind === "organization" && key.createdBy ? `by ${key.createdBy.name}` : null,
			key.lastUsedAt ? `last used ${relativeTime(key.lastUsedAt)}${key.lastUsedIp ? ` from ${key.lastUsedIp}` : ""}` : "never used",
			key.expiresAt ? (new Date(key.expiresAt) < new Date() ? "expired" : `expires ${relativeTime(key.expiresAt)}`) : null,
		]
			.filter(Boolean)
			.join(", ");

	async function copySecret() {
		const { keys } = props();
		if (keys.revealed && (await copyText(keys.revealed.secret))) toasts.show("Key copied");
		else toasts.show("Copy failed. Select the key and copy it by hand.", "error");
	}

	return { meta, copySecret };
}
