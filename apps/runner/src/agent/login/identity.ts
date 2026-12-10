/**
 * Who a sign-in signed in as, read from the credentials directory the CLI just wrote: the provider's own account
 * email and id. The API keeps them on the agent account (settings show the email) and refuses a sign-in again as
 * another provider account. Null when the files do not say (Cursor, an older CLI): nothing is refused then.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BuiltinProvider } from "@yard/shared/contract";

export interface LoginIdentity {
	email: string | null;
	accountId: string;
}

const json = (path: string): Record<string, unknown> | null => {
	try {
		const value = JSON.parse(readFileSync(path, "utf8")) as unknown;
		return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
	} catch {
		return null;
	}
};

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim().slice(0, 200) : null);

/** The claims of a JWT, without checking its signature: the CLI got it from the provider a moment ago. */
const claims = (token: unknown): Record<string, unknown> | null => {
	const part = typeof token === "string" ? token.split(".")[1] : undefined;
	if (!part) return null;
	try {
		const value = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as unknown;
		return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
	} catch {
		return null;
	}
};

/** Claude Code (and the scripted agent): `oauthAccount` in `.claude.json` of the config directory. */
function claude(dir: string): LoginIdentity | null {
	const account = json(join(dir, ".claude.json"))?.oauthAccount as Record<string, unknown> | undefined;
	const accountId = text(account?.accountUuid);
	return accountId ? { email: text(account?.emailAddress), accountId } : null;
}

/** Codex: the id token in `auth.json`. The person is its `sub`; the ChatGPT account id when it has none. */
function codex(dir: string): LoginIdentity | null {
	const tokens = json(join(dir, "auth.json"))?.tokens as Record<string, unknown> | undefined;
	const id = claims(tokens?.id_token);
	const openai = id?.["https://api.openai.com/auth"] as Record<string, unknown> | undefined;
	const accountId = text(id?.sub) ?? text(openai?.chatgpt_account_id) ?? text(tokens?.account_id);
	return accountId ? { email: text(id?.email), accountId } : null;
}

export function readLoginIdentity(provider: BuiltinProvider, dir: string): LoginIdentity | null {
	switch (provider) {
		case "claude":
		case "fake":
			return claude(dir);
		case "codex":
			return codex(dir);
		default:
			return null;
	}
}
