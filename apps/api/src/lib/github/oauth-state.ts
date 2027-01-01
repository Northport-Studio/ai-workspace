import { OneTimeStates } from "../one-time.ts";

/** Why the browser was sent to GitHub's authorize page: to connect a signed-in user, or to sign someone in. */
export type OauthState = { mode: "connect"; userId: string; next: string; /** Make the connection the person's default. */ makeDefault?: boolean } | { mode: "signin"; next: string };

/** Shared by both ways in, because GitHub sends every authorization back to the one registered callback URL. */
export const oauthStates = new OneTimeStates<OauthState>();

/** Only same-site paths are followed after a redirect. */
export const safeNext = (next: string | undefined, fallback: string) => (next && /^\/(?!\/)/.test(next) && !next.includes("\\") ? next : fallback);
