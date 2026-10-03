import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { registerAgentAccountRoutes } from "./agent-accounts.ts";
import { registerAuthRoutes } from "./auth.ts";
import { registerChatRoutes } from "./chats.ts";
import { registerContainerRoutes } from "./containers.ts";
import { registerConflictRoutes } from "./conflicts.ts";
import { registerNotificationRoutes } from "./notifications.ts";
import { registerFeedbackRoutes } from "./feedback.ts";
import { registerTwoFactorRoutes } from "./two-factor.ts";
import { registerFsRoutes } from "./fs.ts";
import { registerGithubRoutes } from "./github.ts";
import { registerRepoRoutes } from "./repos.ts";
import { registerHealthRoutes } from "./health.ts";
import { registerInviteRoutes } from "./invites.ts";
import { registerOrgRoutes } from "./orgs.ts";
import { registerRunnerReleaseRoutes } from "./runner-releases.ts";
import { registerRunnerRoutes } from "./runners.ts";
import { registerScreenRoutes } from "./screens.ts";
import { registerStorageRoutes } from "./storage.ts";
import { registerTestSupportRoutes } from "./test-support.ts";
import { registerWorkspaceContentRoutes } from "./workspace-content.ts";
import { registerWorkspaceRoutes } from "./workspaces.ts";

/** One file per resource, each exporting `register<X>Routes(v1, deps)`. */
export function installV1Routes(v1: App, deps: AppDeps): void {
	registerHealthRoutes(v1);
	registerAuthRoutes(v1, deps);
	registerOrgRoutes(v1, deps);
	registerInviteRoutes(v1, deps);
	registerRunnerRoutes(v1, deps);
	registerRunnerReleaseRoutes(v1, deps);
	registerStorageRoutes(v1, deps);
	registerWorkspaceRoutes(v1, deps);
	registerWorkspaceContentRoutes(v1, deps);
	registerGithubRoutes(v1, deps);
	registerRepoRoutes(v1, deps);
	registerFsRoutes(v1, deps);
	registerAgentAccountRoutes(v1, deps);
	registerChatRoutes(v1, deps);
	registerContainerRoutes(v1, deps);
	registerConflictRoutes(v1, deps);
	registerNotificationRoutes(v1, deps);
	registerFeedbackRoutes(v1, deps);
	registerTwoFactorRoutes(v1, deps);
	registerScreenRoutes(v1, deps);
	registerTestSupportRoutes(v1, deps);
}
