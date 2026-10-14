/**
 * Samples for the Review section of /design-system: a digest the runner computed from the openstatus #2650 fixture
 * (`apps/runner/src/review/__fixtures__`), with the EKS #3412 input renames added, and example agent words.
 */
import type { ReviewDigest, ReviewExplanations } from "@yard/shared/contract";
import digest from "./review-demo.json";

export const demoDigest = digest as unknown as ReviewDigest;

const RESOLVE = "packages/api/src/auth/resolve-active-workspace.ts#function:resolveActiveWorkspace";
const AUTH = "apps/server/src/libs/middlewares/auth.ts#function:authMiddleware";

export const demoExplanations: ReviewExplanations = {
	whatChanged: [
		{ text: "Adds an OAuth 2.1 authorization server, so MCP clients can connect without an API key: registration, consent, tokens, refresh and revoke.", changeIds: ["apps/server/src/routes/oauth/index.ts"] },
		{ text: "The public API accepts an OAuth access token wherever it accepted an API key, sent as a bearer token or the old header.", changeIds: [AUTH] },
		{ text: "Soft-deleted users stop resolving a workspace in the dashboard API.", changeIds: [RESOLVE] },
	],
	perChange: {
		[RESOLVE]: "Its user lookup moved into resolveUserWorkspaces, which now also requires deletedAt to be empty.",
		[AUTH]: "Reads the credential through extractCredential: a bearer token or the old header.",
	},
};
