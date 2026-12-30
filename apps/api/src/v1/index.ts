import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { registerAdminRoutes } from "./admin.ts";
import { registerAdminInsightRoutes } from "./admin-insights.ts";
import { registerMigrationRoutes } from "./migrations.ts";
import { registerRunMoveRoutes } from "./run-moves.ts";
import { registerViewRoutes } from "./views.ts";
import { registerCountRoutes } from "./counts.ts";
import { registerInboxRoutes } from "./inbox.ts";
import { registerOrgConversationRoutes } from "./conversations-org.ts";
import { registerInboxSourceRoutes } from "./inbox-sources.ts";
import { registerInboundMailRoutes } from "./inbound-mail.ts";
import { registerItemRoutes } from "./items.ts";
import { registerObjectRoutes } from "./objects.ts";
import { registerPhotoRoutes } from "./photos.ts";
import { registerFileRoutes } from "./files.ts";
import { registerHistoryRoutes } from "./history.ts";
import { registerHostedAppRoutes } from "./hosted-apps.ts";
import { registerItemRelationRoutes } from "./item-relations.ts";
import { registerItemWorkRoutes } from "./item-work.ts";
import { registerRunRoutes } from "./runs.ts";
import { registerAliasRoutes } from "./aliases.ts";
import { registerProjectTemplateRoutes } from "./project-templates.ts";
import { registerProjectRoutes } from "./projects.ts";
import { registerOrgHomeRoutes } from "./org-home.ts";
import { registerAutomationRoutes } from "./automations.ts";
import { registerObjectSearchRoutes } from "./object-search.ts";
import { registerLoginRoutes } from "./logins.ts";


import { registerTestRoutes } from "./tests.ts";


import { registerAppRoutes } from "./apps.ts";

import { registerRemoteRunRoutes } from "./remote-runs.ts";
import { registerAgentAccountRoutes } from "./agent-accounts.ts";
import { registerBucketRoutes } from "./buckets.ts";
import { registerCommentRoutes } from "./comments.ts";
import { registerLinkRoutes } from "./links.ts";
import { registerSubscriptionRoutes } from "./subscriptions.ts";
import { registerSearchRoutes } from "./search.ts";
import { registerConversationRoutes } from "./conversations.ts";



import { registerApiKeyRoutes } from "./api-keys.ts";
import { registerCliLoginRoutes } from "./cli-login.ts";
import { registerDirectRoutes } from "./direct.ts";
import { registerAuthRoutes } from "./auth.ts";
import { registerChatRoutes } from "./chats.ts";
import { registerCrewRoutes } from "./crew.ts";
import { registerAgentUsageRoutes } from "./agent-usage.ts";
import { registerWorkspaceAgentRoutes } from "./workspace-agents.ts";
import { registerContainerRoutes } from "./containers.ts";
import { registerMergeQueueRoutes } from "./merge-queue.ts";
import { registerConflictRoutes } from "./conflicts.ts";

import { registerNotificationRoutes } from "./notifications.ts";
import { registerFeedbackInboxRoutes } from "./feedback-inbox.ts";
import { registerFeedbackRoutes } from "./feedback.ts";
import { registerTwoFactorRoutes } from "./two-factor.ts";
import { registerFsRoutes } from "./fs.ts";
import { registerGithubRoutes } from "./github.ts";
import { registerGithubSigninRoutes } from "./github-signin.ts";
import { registerRepoRoutes } from "./repos.ts";
import { registerHealthRoutes } from "./health.ts";
import { registerRunnerConnectRoutes } from "./runner-connect.ts";
import { registerIntegrationRoutes } from "./integrations.ts";
import { registerInviteRoutes } from "./invites.ts";
import { registerOrgRoutes } from "./orgs.ts";
import { registerRunnerReleaseRoutes } from "./runner-releases.ts";
import { registerPublicHostingRoutes } from "./public-hosting.ts";
import { registerRunnerRoutes } from "./runners.ts";
import { registerRunnerPromotionRoutes } from "./runner-promotions.ts";
import { registerSecretNameRoutes } from "./secret-names.ts";
import { registerVaultRoutes } from "./vault.ts";
import { registerScreenRoutes } from "./screens.ts";
import { registerSheetRoutes } from "./sheets.ts";
import { registerDocShareRoutes } from "./doc-shares.ts";
import { registerLiveDocRoutes } from "./live-docs.ts";
import { registerContextRoutes } from "./context.ts";
import { registerEntityRoutes } from "./entities.ts";
import { registerModHookRoutes } from "./mod-hooks.ts";
import { registerModFileRoutes } from "./mod-files.ts";
import { registerModRoutes } from "./mods.ts";
import { installModRoutes } from "../lib/mods/routes.ts";
import { registerModReauthRoutes } from "./mods-reauth.ts";
import { registerInvestigationRoutes } from "./investigations.ts";

import { registerStorageRoutes } from "./storage.ts";
import { registerTestSupportRoutes } from "./test-support.ts";
import { registerWorkspaceContentRoutes } from "./workspace-content.ts";
import { registerWorkspaceRoutes } from "./workspaces.ts";
import { registerStatusPublicRoutes } from "./status-public.ts";

/** One file per resource, each exporting `register<X>Routes(v1, deps)`. */
export function installV1Routes(v1: App, deps: AppDeps): void {
	registerHealthRoutes(v1, deps.env.PUBLIC_WEB_URL);
	registerAuthRoutes(v1, deps);
	registerOrgRoutes(v1, deps);
	registerApiKeyRoutes(v1, deps);
	registerCliLoginRoutes(v1, deps);
	registerRunnerConnectRoutes(v1, deps);
	registerInviteRoutes(v1, deps);

	registerRunnerRoutes(v1, deps);
	registerRunnerPromotionRoutes(v1, deps);
	registerVaultRoutes(v1, deps);
	registerSecretNameRoutes(v1, deps);
	registerPublicHostingRoutes(v1, deps);
	registerRunnerReleaseRoutes(v1, deps);
	registerStorageRoutes(v1, deps);
	registerIntegrationRoutes(v1, deps);
	registerBucketRoutes(v1, deps);
	registerWorkspaceRoutes(v1, deps);
	registerWorkspaceContentRoutes(v1, deps);
	registerSheetRoutes(v1, deps);
	registerDocShareRoutes(v1, deps);
	registerLiveDocRoutes(v1, deps);
	registerEntityRoutes(v1, deps);
	registerContextRoutes(v1, deps);
	registerModRoutes(v1, deps);
	registerModFileRoutes(v1, deps);
	registerModReauthRoutes(v1, deps);
	registerModHookRoutes(v1, deps);
	registerInvestigationRoutes(v1, deps);

	registerGithubRoutes(v1, deps);
	registerGithubSigninRoutes(v1, deps);
	registerRepoRoutes(v1, deps);
	registerFsRoutes(v1, deps);
	registerAgentAccountRoutes(v1, deps);
	registerChatRoutes(v1, deps);
	registerCrewRoutes(v1, deps);
	registerAgentUsageRoutes(v1, deps);
	registerWorkspaceAgentRoutes(v1, deps);
	registerContainerRoutes(v1, deps);
	registerMergeQueueRoutes(v1, deps);
	// Each By Yard mod's own routes (`mods/<mod>/api/`), here because Hosting's static segments (`env`, `settings`,
	// `config`) go before the `{repo}/{name}` routes of `registerAppRoutes` that would otherwise look like them.
	installModRoutes(v1, deps);
	registerAppRoutes(v1, deps);
	registerRemoteRunRoutes(v1, deps);
	registerTestRoutes(v1, deps);
	registerStatusPublicRoutes(v1, deps);
	registerConflictRoutes(v1, deps);
	registerCommentRoutes(v1, deps);
	registerLinkRoutes(v1, deps);
	registerSubscriptionRoutes(v1, deps);
	registerSearchRoutes(v1, deps);
	registerConversationRoutes(v1, deps);
	registerNotificationRoutes(v1, deps);
	registerFeedbackRoutes(v1, deps);
	registerFeedbackInboxRoutes(v1, deps);
	registerTwoFactorRoutes(v1, deps);
	registerScreenRoutes(v1, deps);
	registerDirectRoutes(v1, deps);
	registerAdminRoutes(v1, deps);
	registerAdminInsightRoutes(v1, deps);
	registerMigrationRoutes(v1, deps);
	registerRunMoveRoutes(v1, deps);
	registerViewRoutes(v1, deps);
	registerCountRoutes(v1, deps);
	registerInboxSourceRoutes(v1, deps);
	registerInboxRoutes(v1, deps);
	registerOrgConversationRoutes(v1, deps);
	registerInboundMailRoutes(v1, deps);
	registerItemRoutes(v1, deps);
	registerObjectRoutes(v1, deps);
	registerPhotoRoutes(v1, deps);
	registerFileRoutes(v1, deps);
	registerHistoryRoutes(v1, deps);
	registerHostedAppRoutes(v1, deps);
	registerItemRelationRoutes(v1, deps);
	registerItemWorkRoutes(v1, deps);
	registerRunRoutes(v1, deps);
	registerAliasRoutes(v1, deps);
	registerProjectRoutes(v1, deps);
	registerOrgHomeRoutes(v1, deps);
	registerProjectTemplateRoutes(v1, deps);
	registerAutomationRoutes(v1, deps);
	registerObjectSearchRoutes(v1, deps);
	registerLoginRoutes(v1, deps);
	registerTestSupportRoutes(v1, deps);
}
