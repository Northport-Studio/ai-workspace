/**
 * Signing in again after a change of a mod asked for more access (`contract/mod-reauth.ts`): what the change asks,
 * written for people. The mod's own page and setup read theirs through `ModSetupState.reauth`.
 */
import type { ModReauthAsk, ModReauthDto } from "@yard/shared/contract";

/** One ask in words: "your own STRIPE_KEY", "sign in to atlassian", "atlassian: write:jira-work". */
export function reauthText(ask: Pick<ModReauthAsk, "name" | "kind" | "scopes">): string {
	if (ask.kind === "secret") return `your own ${ask.name}`;
	return ask.scopes.length ? `${ask.name}: ${ask.scopes.join(", ")}` : `sign in to ${ask.name}`;
}

/** The ask "Re-authorise mine" does first: the caller's first one not given yet; null when nothing waits on them. */
export function nextAsk(reauth: ModReauthDto | null): ModReauthAsk | null {
	return reauth?.asks.find((ask) => reauth.mine.includes(ask.name)) ?? null;
}

/** "1 of 3 members re-authorised"; for a person's own mod, nothing. */
export function reauthCount(reauth: Pick<ModReauthDto, "done" | "members">): string | null {
	return reauth.members > 1 ? `${reauth.done} of ${reauth.members} members re-authorised` : null;
}
