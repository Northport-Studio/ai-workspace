/**
 * Who may call what. Every operation in the OpenAPI document must appear in
 * `ROUTES` with a policy; a new route without one fails this test. For each
 * route the people who must be refused are checked first (anonymous, someone
 * from another organization, a viewer, a plain member), then the people who
 * must get through.
 *
 * No runner is connected, so a call that passes authorization usually ends
 * in `409 runner_offline`: that still proves it got past the gate.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { action, actionFolder, actionRun, actionSecret, actionTool, actionVersion, appEnvironment, crewRule, workspaceAgent, canvasSheet, chat, modDraft, modRevision, modSource, comment, commentThread, container, cronMonitor, feedbackEntry, feedbackForm, fileConflict, flow, flowRun, githubInstallation, goal, insightBoard, insightCard, insightSource, incidentDraft, incidentEvidence, monitorAlertChannel, monitorEnvironment, monitorEnvVar, monitorSource, notification, repo, statusSubscriber, workspaceMember, workspaceRepo, docEdit, entityLink, conversation, conversationMember, conversationMessage, agentProposal, approvalRule, cycle, cycleGoal, task, calendarEntry, secretName, savedView, pin, inboxFolder, inboxThread, inboxSource, inboxRule, item, itemRelation, itemQueue, label, run, object, automation, automationRun, loginVaultEntry, photo, projectTemplate, research, researchExample, integration, app as hostedApp } from "../db/schema/index.ts";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { EMPTY_ALERT_STATE } from "../db/schema/monitors.ts";
import { DEFAULT_ALERT_SETTINGS, FlowBundle, FlowStep } from "@yard/shared/contract";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { createEntity } from "../lib/entities/store.ts";
import { FEATURE_DEFS, FEATURES, type FeatureKey } from "@yard/shared/mod";
import { featureOfApiRoute } from "../lib/features.ts";
import { projectAliasOf } from "./project-aliases.ts";

type Actor = "anon" | "outsider" | "viewer" | "member" | "admin";
type Policy =
	/** No session needed. */
	| "public"
	/** Any signed-in person; not tied to an organization. */
	| "user"
	| "org.member"
	| "org.admin"
	| "org.owner"
	| "ws.view"
	| "ws.edit"
	| "ws.own"
	/** A personal resource (here: the member's). Everyone else gets 404. */
	| "mine"
	/** Instance administrators only. */
	| "instance.admin";

type Outcome = "ok" | 401 | 403 | 404;

const EXPECT: Record<Exclude<Policy, "public">, Record<Actor, Outcome>> = {
	user: { anon: 401, outsider: "ok", viewer: "ok", member: "ok", admin: "ok" },
	"org.member": { anon: 401, outsider: 404, viewer: "ok", member: "ok", admin: "ok" },
	"org.admin": { anon: 401, outsider: 404, viewer: 403, member: 403, admin: "ok" },
	"org.owner": { anon: 401, outsider: 404, viewer: 403, member: 403, admin: 403 },
	"ws.view": { anon: 401, outsider: 404, viewer: "ok", member: "ok", admin: "ok" },
	"ws.edit": { anon: 401, outsider: 404, viewer: 403, member: "ok", admin: "ok" },
	"ws.own": { anon: 401, outsider: 404, viewer: 403, member: 403, admin: "ok" },
	mine: { anon: 401, outsider: 404, viewer: 404, member: "ok", admin: 404 },
	"instance.admin": { anon: 401, outsider: 403, viewer: 403, member: 403, admin: 403 },
};

interface Route {
	policy: Policy;
	body?: unknown;
	query?: string;
	/** The allowed call would destroy what later rows need (or the caller's own session): only the refusals are checked. */
	skipAllowed?: boolean;
}

const fs = "scope=workspace";
const appSpec = { kind: "service", start: "bun run start", ports: [{ port: 3000 }] };
const wt = "scope=worktree&container=bulk-select&repo=atlas";

const ROUTES: Record<string, Route> = {
	"GET /v1/health": { policy: "public" },
	"POST /v1/auth/signup": { policy: "public" },
	"POST /v1/auth/signin": { policy: "public" },
	"GET /v1/auth/providers": { policy: "public" },
	"POST /v1/auth/github/url": { policy: "public", body: {}, skipAllowed: true },
	"GET /v1/auth/github/signup": { policy: "public", query: "ticket=nope", skipAllowed: true },
	"POST /v1/auth/github/signup": { policy: "public", body: { ticket: "nope", email: "x@y.dev", password: "long enough password", name: "X" }, skipAllowed: true },
	"POST /v1/auth/signout": { policy: "public" },
	"GET /v1/invites/{token}": { policy: "public" },
	// The signed link is the credential; a wrong one is refused with 400 (email-preferences.test.ts).
	"POST /v1/email/unsubscribe": { policy: "public", query: "u=usr_x&c=comments&t=nope", skipAllowed: true },
	"GET /v1/runner/releases": { policy: "public" },
	"GET /v1/runner/releases/{version}/{file}": { policy: "public" },
	// Yard for desktop's installers (lib/desktop-releases.test.ts); 404 here, where no release holds them.
	"GET /v1/desktop/latest": { policy: "public" },
	"GET /v1/desktop/latest/{file}": { policy: "public" },
	"GET /v1/desktop/releases/{tag}/{file}": { policy: "public" },

	"GET /v1/auth/me": { policy: "user" },
	"PATCH /v1/auth/me": { policy: "user", body: { name: "Renamed" } },
	"POST /v1/auth/me/onboarding": { policy: "user" },
	"GET /v1/auth/me/preferences": { policy: "user" },
	"PATCH /v1/auth/me/preferences": { policy: "user", body: { layout: { leftPinned: false } } },
	"GET /v1/auth/email-preferences": { policy: "user" },
	"PUT /v1/auth/email-preferences": { policy: "user", body: { comments: true } },
	// These three answer a signed-in caller with a business error for the sample input (wrong code, wrong password, bad token).
	"POST /v1/auth/verify": { policy: "user", body: { code: "000000" }, skipAllowed: true },
	"POST /v1/auth/verify/resend": { policy: "user" },
	"PUT /v1/auth/password": { policy: "user", body: { current: "wrong password", next: "another long password" }, skipAllowed: true },
	"GET /v1/orgs": { policy: "user" },
	"POST /v1/orgs": { policy: "user", body: { name: "Another" } },
	"POST /v1/invites/{token}/accept": { policy: "user", skipAllowed: true },
	"POST /v1/github/connect-url": { policy: "user", body: { next: "/account" } },
	"GET /v1/github/me": { policy: "user" },
	"DELETE /v1/github/me": { policy: "user" },
	"GET /v1/github/me/disconnect-preview": { policy: "user" },
	"PUT /v1/github/pat": { policy: "user", body: { token: "ghp_0123456789abcdefghij" }, skipAllowed: true },
	// One's own connections only: anyone else's id is not found (asserted in github-connections.test.ts).
	"GET /v1/github/connections": { policy: "user" },
	"PUT /v1/github/connections/{id}/default": { policy: "user" },
	"PATCH /v1/github/connections/{id}": { policy: "user", body: { label: "Work" } },
	"GET /v1/github/connections/{id}/repos": { policy: "user" },
	"DELETE /v1/github/connections/{id}": { policy: "user" },
	"GET /v1/agent/catalog": { policy: "user" },
	"GET /v1/agent-accounts": { policy: "user" },
	"POST /v1/agent-accounts": { policy: "user", body: { provider: "claude" } },
	"GET /v1/notifications": { policy: "user" },
	"POST /v1/notifications/read-all": { policy: "user" },
	// Scoped to the caller in the query itself: someone else's id changes nothing (asserted separately below).
	"POST /v1/notifications/{id}/read": { policy: "user" },
	// Marks only the caller's own notifications for that page.
	"POST /v1/notifications/seen": { policy: "user", body: { path: "/" } },

	"GET /v1/me/api-keys": { policy: "user" },
	"POST /v1/me/api-keys": { policy: "user", body: { name: "ci", scopes: ["read"] } },
	// Revokes the calling API key; a session is told to sign out in the app instead (asserted in api-keys.test.ts).
	"POST /v1/cli/logout": { policy: "user", skipAllowed: true },
	// Old CLIs' `yard login` (before 0.56): 410 with what to do, for anyone.
	"POST /v1/cli/login/start": { policy: "public" },
	"POST /v1/cli/login/poll": { policy: "public" },
	// Connecting a runner (runner-connect.test.ts): the machine starts and polls; a signed-in person confirms in the browser.
	"POST /v1/runners/connect/start": { policy: "public", body: { machine: { hostname: "laptop", os: "linux", mode: "docker" } } },
	"POST /v1/runners/connect/poll": { policy: "public", body: { deviceToken: "nope-nope-nope" }, skipAllowed: true },
	// No pending connection has this code: a signed-in caller gets past the gate and finds nothing.
	"GET /v1/runners/connect/{code}": { policy: "user" },
	"POST /v1/runners/connect/{code}/approve": { policy: "user", body: { personal: true } },
	"POST /v1/runners/connect/{code}/deny": { policy: "user" },
	// The same flow under its own name (`yard connect`, Yard for desktop): one code for the CLI key and, if chosen, a runner.
	"POST /v1/connect/start": { policy: "public", body: { machine: { hostname: "laptop", os: "linux", mode: "docker" }, purpose: "connect" } },
	"POST /v1/connect/poll": { policy: "public", body: { deviceToken: "nope-nope-nope" }, skipAllowed: true },
	"GET /v1/connect/{code}": { policy: "user" },
	"POST /v1/connect/{code}/approve": { policy: "user", body: { runner: false } },
	"POST /v1/connect/{code}/deny": { policy: "user" },

	"POST /v1/me/api-keys/{id}/rotate": { policy: "mine", body: { graceHours: 0 } },
	"DELETE /v1/me/api-keys/{id}": { policy: "mine", skipAllowed: true },
	"DELETE /v1/agent-accounts/{id}": { policy: "mine", skipAllowed: true },
	"PATCH /v1/agent-accounts/{id}": { policy: "mine", body: { label: "Work" } },
	"PUT /v1/agent-accounts/{id}/active": { policy: "mine" },
	"PUT /v1/agent-accounts/{id}/cap": { policy: "mine", body: { monthlyCapCents: 5000, capAction: "fallback" } },
	"POST /v1/agent-accounts/{id}/login": { policy: "mine", body: {} },
	"GET /v1/agent-accounts/{id}/login": { policy: "mine" },
	"POST /v1/agent-accounts/{id}/login/code": { policy: "mine", body: { code: "abc" } },
	"POST /v1/agent-accounts/{id}/login/cancel": { policy: "mine" },
	"GET /v1/chats/{id}/children": { policy: "ws.view" },
	// A chat's own owner only; the sample chat has none, so everyone who gets through is told `not_your_chat` (crew-work.test.ts covers the rest).
	"POST /v1/chats/{id}/second-opinions": { policy: "ws.edit", body: { text: "What do you think?" }, skipAllowed: true },
	"POST /v1/chats/{id}/second-opinions/{child}/send": { policy: "ws.edit", body: {}, skipAllowed: true },
	"POST /v1/chats/{id}/second-opinions/{child}/follow-up": { policy: "ws.edit", body: { text: "And then?" }, skipAllowed: true },
	"POST /v1/chats/{id}/second-opinions/{child}/dismiss": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/chats/{id}/steps/start": { policy: "ws.edit", body: { messageId: "msg_nope" }, skipAllowed: true },
	"POST /v1/chats/{id}/held/choose": { policy: "ws.edit", body: { agentId: "wag_nope" }, skipAllowed: true },
	"GET /v1/workspaces/{ws}/agents": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/agents": { policy: "ws.own", body: { provider: "claude", name: "Reviewer" } },
	"PUT /v1/workspaces/{ws}/agents/order": { policy: "ws.own", body: { ids: [] } },
	"PATCH /v1/workspace-agents/{id}": { policy: "ws.own", body: { instructions: "Run the tests." } },
	"DELETE /v1/workspace-agents/{id}": { policy: "ws.own", skipAllowed: true },
	"GET /v1/workspaces/{ws}/agent-accounts": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/agent-accounts": { policy: "ws.view", body: { accounts: [] } },
	"GET /v1/workspaces/{ws}/crew": { policy: "ws.view" },
	"PATCH /v1/workspaces/{ws}/crew": { policy: "ws.own", body: { agentTurnLimit: 3 } },
	"POST /v1/workspaces/{ws}/crew/rules": { policy: "ws.own", skipAllowed: true, body: { name: "Code", agentIds: ["wag_nope"] } },
	"PUT /v1/workspaces/{ws}/crew/rules/order": { policy: "ws.own", body: { ids: [] } },
	"PATCH /v1/crew-rules/{id}": { policy: "ws.own", body: { name: "Writing code" } },
	"DELETE /v1/crew-rules/{id}": { policy: "ws.own", skipAllowed: true },
	"GET /v1/containers/{id}/crew": { policy: "ws.view" },
	"PUT /v1/containers/{id}/crew/{rule}": { policy: "ws.edit", body: { mode: "agent_picks" } },
	"DELETE /v1/containers/{id}/crew/{rule}": { policy: "ws.edit" },
	"PUT /v1/agent-accounts/{id}/workspaces/{ws}": { policy: "mine" },
	"DELETE /v1/agent-accounts/{id}/workspaces/{ws}": { policy: "mine" },

	// Claiming the first admin: any signed-in person may ask (there is no admin in this test). A wrong code is refused past the gate.
	"GET /v1/admin/claim": { policy: "user" },
	"POST /v1/admin/claim/request": { policy: "user" },
	"POST /v1/admin/claim": { policy: "user", body: { code: "0000-0000" }, skipAllowed: true },
	"GET /v1/admin/users": { policy: "instance.admin" },
	"PATCH /v1/admin/users/{id}": { policy: "instance.admin", body: { isAdmin: false } },
	"DELETE /v1/admin/users/{id}/sessions": { policy: "instance.admin" },
	"GET /v1/admin/runners": { policy: "instance.admin" },
	"GET /v1/admin/migrations": { policy: "instance.admin" },
	// The rollout (DM44): rollout.test.ts covers what an instance admin gets.
	"GET /v1/admin/migrations/dry-run": { policy: "instance.admin" },
	"GET /v1/admin/migrations/check": { policy: "instance.admin" },
	"PUT /v1/admin/migrations/orgs/{org}/flag": { policy: "instance.admin", body: { state: "on" } },
	"POST /v1/admin/migrations/orgs/{org}/rollback": { policy: "instance.admin", body: { reason: "authz" } },
	"GET /v1/admin/migrations/soak": { policy: "instance.admin" },
	"POST /v1/admin/migrations/cleanup/{step}": { policy: "instance.admin", body: { confirm: "task" } },
	"GET /v1/admin/insights/overview": { policy: "instance.admin" },
	"GET /v1/admin/insights/usage": { policy: "instance.admin" },
	"GET /v1/admin/insights/usage/compare": { policy: "instance.admin", query: "a=opus&b=sonnet" },
	"GET /v1/admin/insights/orgs": { policy: "instance.admin" },
	"GET /v1/admin/insights/people": { policy: "instance.admin" },
	"PATCH /v1/admin/feedback/{id}": { policy: "instance.admin", body: { status: "seen" } },
	"GET /v1/admin/email": { policy: "instance.admin" },
	"POST /v1/admin/email/test": { policy: "instance.admin" },
	"GET /v1/admin/audit": { policy: "instance.admin" },
	"GET /v1/admin/system": { policy: "instance.admin" },
	"PUT /v1/admin/settings/signup": { policy: "instance.admin", body: { requiresApproval: false } },
	"GET /v1/admin/instance-settings": { policy: "instance.admin" },
	"PUT /v1/admin/instance-settings/{key}": { policy: "instance.admin", body: { value: "off" } },
	"POST /v1/admin/runners": { policy: "instance.admin", body: { name: "official-01" } },
	"POST /v1/admin/runners/{id}/rotate-token": { policy: "instance.admin" },
	"GET /v1/admin/runners/{id}/setup": { policy: "instance.admin" },
	"POST /v1/admin/runners/{id}/update": { policy: "instance.admin" },
	"POST /v1/admin/runners/{id}/cancel-update": { policy: "instance.admin" },
	"PATCH /v1/admin/runners/{id}": { policy: "instance.admin", body: { agentConcurrency: 6, load: { cpuThreshold: 80 } } },
	"GET /v1/admin/runners/{id}/queue": { policy: "instance.admin" },
	"POST /v1/admin/runners/{id}/retry-failed": { policy: "instance.admin", body: {} },
	"POST /v1/admin/runners/{id}/device/approve": { policy: "instance.admin" },
	"POST /v1/admin/runners/{id}/device/reject": { policy: "instance.admin" },
	"GET /v1/admin/runner-promotions": { policy: "instance.admin" },
	"POST /v1/admin/runner-promotions/{id}/confirm": { policy: "instance.admin", body: { tier: "standard", hosting: "keep", releaseDomains: [] } },
	"POST /v1/admin/runner-promotions/{id}/decline": { policy: "instance.admin" },
	"POST /v1/orgs/{org}/runners/{id}/promotion": { policy: "instance.admin", body: { tier: "standard", hosting: "keep" } },
	"DELETE /v1/orgs/{org}/runners/{id}/promotion": { policy: "instance.admin" },
	"POST /v1/me/runners/{id}/promotion": { policy: "instance.admin", body: { tier: "standard", hosting: "keep" } },
	"DELETE /v1/me/runners/{id}/promotion": { policy: "instance.admin" },
	"POST /v1/admin/runners/{id}/device/reset": { policy: "instance.admin" },

	"GET /v1/orgs/{org}": { policy: "org.member" },
	"PATCH /v1/orgs/{org}": { policy: "org.admin", body: { retentionDays: 90 } },
	"DELETE /v1/orgs/{org}": { policy: "org.owner" },
	"POST /v1/orgs/{org}/transfer": { policy: "org.owner", body: { userId: "usr_nobody" } },
	"GET /v1/orgs/{org}/people": { policy: "org.member" },
	"GET /v1/orgs/{org}/agent-roster": { policy: "org.member" },
	"GET /v1/me/notification-prefs": { policy: "user" },
	"PUT /v1/me/notification-prefs": { policy: "user", body: { digest: "weekly" } },
	"GET /v1/orgs/{org}/members": { policy: "org.member" },
	"PATCH /v1/orgs/{org}/members/{userId}": { policy: "org.admin", body: { role: "member" } },
	"DELETE /v1/orgs/{org}/members/{userId}": { policy: "org.admin" },
	"POST /v1/orgs/{org}/invites": { policy: "org.admin", body: { role: "member" } },
	"GET /v1/orgs/{org}/invites": { policy: "org.admin" },
	"DELETE /v1/orgs/{org}/invites/{id}": { policy: "org.admin" },
	"POST /v1/orgs/{org}/invites/{id}/resend": { policy: "org.admin", skipAllowed: true },
	"GET /v1/orgs/{org}/api-keys": { policy: "org.admin" },
	"POST /v1/orgs/{org}/api-keys": { policy: "org.admin", body: { name: "deploy", scopes: ["read"] } },
	"POST /v1/orgs/{org}/api-keys/{id}/rotate": { policy: "org.admin", body: { graceHours: 0 } },
	"DELETE /v1/orgs/{org}/api-keys/{id}": { policy: "org.admin", skipAllowed: true },
	"GET /v1/me/integrations": { policy: "user" },
	// Connecting checks the key with Mistral: only the refusals are checked here (integrations.test.ts does the rest).
	"PUT /v1/me/integrations/{provider}": { policy: "user", body: { apiKey: "mistral-key-123" }, skipAllowed: true },
	"DELETE /v1/me/integrations/{provider}": { policy: "user" },
	"GET /v1/orgs/{org}/integrations": { policy: "org.member" },
	"PUT /v1/orgs/{org}/integrations/{provider}": { policy: "org.admin", body: { apiKey: "mistral-key-123" }, skipAllowed: true },
	"DELETE /v1/orgs/{org}/integrations/{provider}": { policy: "org.admin" },
	// Integrations built by agents (A64): the project in the body is the gate; no runner, so building ends in 409.
	"GET /v1/orgs/{org}/built-integrations": { policy: "org.member" },
	"POST /v1/orgs/{org}/built-integrations": { policy: "ws.edit", body: { project: "set in beforeAll", name: "authz-built", title: "Authz built", prompt: "Read the orders." } },
	"GET /v1/built-integrations/{id}": { policy: "ws.view" },
	"POST /v1/built-integrations/{id}/build": { policy: "ws.edit", body: {} },
	"POST /v1/built-integrations/{id}/test": { policy: "ws.edit" },
	"GET /v1/built-integrations/{id}/versions": { policy: "ws.view" },
	"GET /v1/stt/status": { policy: "user" },
	"POST /v1/stt/transcribe": { policy: "user", body: { audio: "aGVsbG8=" } },
	"GET /v1/me/runners": { policy: "user" },
	"POST /v1/me/runners": { policy: "user", body: { name: "another-pc" } },
	"PATCH /v1/me/runners/{id}": { policy: "mine", body: { othersCanEdit: true, load: { hysteresis: 5 } } },
	"GET /v1/me/runners/{id}/queue": { policy: "mine" },
	"POST /v1/me/runners/{id}/retry-failed": { policy: "mine", body: {} },
	"POST /v1/me/runners/{id}/update": { policy: "mine", body: {} },
	"POST /v1/me/runners/{id}/restart": { policy: "mine", body: {} },
	"GET /v1/me/runners/{id}/busy": { policy: "mine" },
	"POST /v1/me/runners/{id}/cancel-update": { policy: "mine" },
	"DELETE /v1/me/runners/{id}": { policy: "mine", skipAllowed: true },
	"POST /v1/me/runners/{id}/rotate-token": { policy: "mine" },
	"GET /v1/me/runners/{id}/setup": { policy: "mine" },
	"POST /v1/me/runners/{id}/device/approve": { policy: "mine" },
	"POST /v1/me/runners/{id}/device/reject": { policy: "mine" },
	"POST /v1/me/runners/{id}/device/reset": { policy: "mine" },
	"PUT /v1/me/runners/{id}/direct": { policy: "mine", body: { url: "https://my-pc.northport.dev" } },
	"DELETE /v1/me/runners/{id}/direct": { policy: "mine" },
	"POST /v1/me/runners/{id}/direct/verify": { policy: "mine" },
	// Hosting on runners (docs/hosting.md). The runner is offline: settings are saved for when it connects.
	"GET /v1/me/runners/{id}/hosting": { policy: "mine" },
	"PUT /v1/me/runners/{id}/hosting": { policy: "mine", body: { enabled: true, domain: "apps.my-pc.dev" } },
	"POST /v1/me/runners/{id}/hosting/test-route": { policy: "mine" },
	"POST /v1/me/runners/{id}/hosting/doctor": { policy: "mine" },
	"POST /v1/me/runners/{id}/hosting/doctor/apply": { policy: "mine", body: { proposalId: "prop_x" } },
	"POST /v1/orgs/{org}/runners/{id}/hosting/test-route": { policy: "org.admin" },
	"POST /v1/orgs/{org}/runners/{id}/hosting/doctor": { policy: "org.admin" },
	"POST /v1/orgs/{org}/runners/{id}/hosting/doctor/apply": { policy: "org.admin", body: { proposalId: "prop_x" } },
	"POST /v1/admin/runners/{id}/hosting/test-route": { policy: "instance.admin" },
	"POST /v1/admin/runners/{id}/hosting/doctor": { policy: "instance.admin" },
	"POST /v1/admin/runners/{id}/hosting/doctor/apply": { policy: "instance.admin", body: { proposalId: "prop_x" } },
	"GET /v1/me/runners/{id}/hosting/proxy-config": { policy: "mine" },
	"GET /v1/orgs/{org}/runners/{id}/hosting/proxy-config": { policy: "org.admin" },
	"GET /v1/admin/runners/{id}/hosting/proxy-config": { policy: "instance.admin" },
	"POST /v1/me/runners/{id}/hosting/verify": { policy: "mine" },
	"GET /v1/orgs/{org}/runners/{id}/hosting": { policy: "org.admin" },
	"PUT /v1/orgs/{org}/runners/{id}/hosting": { policy: "org.admin", body: { enabled: true, domain: "apps.northport.dev", tls: "http01" } },
	"POST /v1/orgs/{org}/runners/{id}/hosting/verify": { policy: "org.admin" },
	"GET /v1/admin/runners/{id}/hosting": { policy: "instance.admin" },
	"PUT /v1/admin/runners/{id}/hosting": { policy: "instance.admin", body: { enabled: false } },
	"POST /v1/admin/runners/{id}/hosting/verify": { policy: "instance.admin" },
	"PUT /v1/admin/runners/{id}/hosting/edge": { policy: "instance.admin", body: { edge: true } },
	"POST /v1/admin/runners/{id}/hosting/domain/vouch": { policy: "instance.admin" },
	"GET /v1/admin/public-hosting": { policy: "instance.admin" },
	"PUT /v1/admin/public-hosting/limits": { policy: "instance.admin", body: { ipPerMinute: 600 } },
	"POST /v1/admin/public-hosting/labels/{label}/suspend": { policy: "instance.admin", body: { reason: "phishing" } },
	"POST /v1/admin/public-hosting/labels/{label}/unsuspend": { policy: "instance.admin" },
	"POST /v1/admin/public-hosting/orgs/{org}/suspend": { policy: "instance.admin", body: { reason: "phishing" } },
	"POST /v1/admin/public-hosting/orgs/{org}/unsuspend": { policy: "instance.admin" },
	"GET /v1/orgs/{org}/runners": { policy: "org.member" },
	// The org vault (decision 22): members read the public key to seal with; admins decide which runners hold it.
	// No runner is connected: setting up and approving get past the gate and are told so (409).
	"GET /v1/orgs/{org}/vault": { policy: "org.member" },
	"GET /v1/workspaces/{ws}/vault": { policy: "ws.view" },
	"GET /v1/me/vaults": { policy: "user" },
	"POST /v1/orgs/{org}/vault": { policy: "org.admin", body: {} },
	"POST /v1/orgs/{org}/vault/grants/{runner}": { policy: "org.admin" },
	"DELETE /v1/orgs/{org}/vault/grants/{runner}": { policy: "org.admin" },
	"POST /v1/orgs/{org}/vault/rotate": { policy: "org.admin" },
	"POST /v1/orgs/{org}/vault/reset": { policy: "org.admin", body: {} },
	// Named secrets (DM38): members list the names shared with them and ask for one; admins name, rename and set values.
	"GET /v1/orgs/{org}/secret-names": { policy: "org.member" },
	"POST /v1/orgs/{org}/secret-names": { policy: "org.admin", body: { name: "AUTHZ_CREATED", value: "authz-secret-value" } },
	"PATCH /v1/orgs/{org}/secret-names/{id}": { policy: "org.admin", body: { visibility: "members" } },
	"PUT /v1/orgs/{org}/secret-names/{id}/value": { policy: "org.admin", body: { value: "authz-secret-value" } },
	"POST /v1/orgs/{org}/secret-names/requests": { policy: "org.member", body: { name: "AUTHZ_REQUESTED" } },
	"GET /v1/projects/{project}/secrets": { policy: "ws.view" },
	"PUT /v1/projects/{project}/secrets/{name}": { policy: "ws.edit", body: { sealed: { id: "sec_aaaaaaaaaaaaaaaaaaaaaaaaaa", sealed: `yv1.vlt_authzfixture.${"A".repeat(43)}.${"B".repeat(16)}.${"C".repeat(22)}` } } },
	// O19: machines. `{id}` is the org's runner: org admins manage it (a personal one is its owner's). The body's org is filled in below.
	"GET /v1/orgs/{org}/machines": { policy: "org.member" },
	"PATCH /v1/runners/{id}/storage": { policy: "org.admin", body: { org: "", mode: "full" } },
	"PUT /v1/runners/{id}/keep": { policy: "org.admin", body: { org: "", projectIds: [] } },
	// Wake-on-LAN: the runner never said how to wake it, so an admin gets past the gate to a 409 no_wake_address.
	"POST /v1/runners/{id}/wake": { policy: "org.admin", body: { org: "" } },
	"PATCH /v1/orgs/{org}/machine-policy": { policy: "org.admin", body: { warnGb: 50 } },
	// Org members (not org viewers or guests): an admin's code adds an org machine, a member's a personal one.
	"POST /v1/orgs/{org}/machine-codes": { policy: "org.member", body: { name: "authz-box" } },
	"POST /v1/machine-codes/redeem": { policy: "public", body: { code: "ymc_not_a_real_code", name: "authz-box" } },
	// O26: billing. No provider here: checkout and the portal answer 404 `not_found`, turning backup on 402.
	"GET /v1/pricing": { policy: "public" },
	"GET /v1/orgs/{org}/billing": { policy: "org.admin" },
	"POST /v1/orgs/{org}/billing/checkout": { policy: "org.admin", body: { plan: "studio", interval: "month" } },
	"POST /v1/orgs/{org}/billing/portal": { policy: "org.admin" },
	"PUT /v1/orgs/{org}/backup": { policy: "org.admin", body: { on: false } },
	"POST /v1/billing/webhook": { policy: "public" },
	"GET /v1/orgs/{org}/usage/run-minutes": { policy: "org.admin" },
	"POST /v1/orgs/{org}/runners": { policy: "org.admin", body: { name: "another-runner" } },
	"DELETE /v1/orgs/{org}/runners/{id}": { policy: "org.admin", skipAllowed: true },
	"POST /v1/orgs/{org}/runners/{id}/rotate-token": { policy: "org.admin" },
	"GET /v1/orgs/{org}/runners/{id}/setup": { policy: "org.admin" },
	// The runner is offline: an admin gets past the gate and is told so (409).
	"POST /v1/orgs/{org}/runners/{id}/update": { policy: "org.admin" },
	"POST /v1/orgs/{org}/runners/{id}/restart": { policy: "org.admin", body: {} },
	"GET /v1/orgs/{org}/runners/{id}/busy": { policy: "org.admin" },
	"POST /v1/orgs/{org}/runners/{id}/cancel-update": { policy: "org.admin" },
	"PATCH /v1/orgs/{org}/runners/{id}": { policy: "org.admin", body: { agentConcurrency: 6, load: { cpuThreshold: 80, memoryThreshold: 85 } } },
	"GET /v1/orgs/{org}/runners/{id}/queue": { policy: "org.member" },
	"POST /v1/orgs/{org}/runners/{id}/retry-failed": { policy: "org.admin", body: {} },
	// No machine waits for a decision: an admin gets past the gate and is told so (409).
	"POST /v1/orgs/{org}/runners/{id}/device/approve": { policy: "org.admin" },
	"POST /v1/orgs/{org}/runners/{id}/device/reject": { policy: "org.admin" },
	"POST /v1/orgs/{org}/runners/{id}/device/reset": { policy: "org.admin" },
	// The sample runner never connected, so it is not pinned: an admin gets past the gate and is told so (409).
	"PUT /v1/orgs/{org}/runners/{id}/direct": { policy: "org.admin", body: { url: "https://runner-1.northport.dev" } },
	"DELETE /v1/orgs/{org}/runners/{id}/direct": { policy: "org.admin" },
	"POST /v1/orgs/{org}/runners/{id}/direct/verify": { policy: "org.admin" },
	"GET /v1/admin/storage/buckets": { policy: "instance.admin" },
	"POST /v1/admin/storage/buckets": { policy: "instance.admin", body: { name: "EU", provider: "r2", endpoint: "https://acc.r2.cloudflarestorage.com", bucket: "yard-eu", accessKeyId: "AK", secretAccessKey: "SK" } },
	"PATCH /v1/admin/storage/buckets/{id}": { policy: "instance.admin", body: { name: "EU" } },
	"DELETE /v1/admin/storage/buckets/{id}": { policy: "instance.admin" },
	"POST /v1/admin/storage/buckets/{id}/test": { policy: "instance.admin" },
	"GET /v1/orgs/{org}/storage/buckets": { policy: "org.member" },
	"POST /v1/orgs/{org}/storage/buckets": { policy: "org.admin", body: { name: "Ours", provider: "r2", endpoint: "https://acc.r2.cloudflarestorage.com", bucket: "northport-files", accessKeyId: "AK", secretAccessKey: "SK" } },
	// No such bucket in this org: an admin gets past the gate and finds nothing.
	"PATCH /v1/orgs/{org}/storage/buckets/{id}": { policy: "org.admin", body: { name: "Renamed" } },
	"DELETE /v1/orgs/{org}/storage/buckets/{id}": { policy: "org.admin" },
	"POST /v1/orgs/{org}/storage/buckets/{id}/test": { policy: "org.admin" },
	"GET /v1/workspaces/{ws}/storage": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/storage/migrate": { policy: "ws.own", body: { bucketId: "bkt_none" } },
	"GET /v1/orgs/{org}/storage": { policy: "org.admin" },
	"PUT /v1/orgs/{org}/storage": { policy: "org.admin", body: { kind: "managed" } },
	"POST /v1/orgs/{org}/storage/test": { policy: "org.admin", body: { kind: "managed" } },
	"GET /v1/orgs/{org}/workspaces": { policy: "org.member" },
	"POST /v1/orgs/{org}/workspaces": { policy: "org.member", body: { name: "New", runnerId: "rnr_none" } },
	// Listed by org membership; whether this workspace is visible is the workspace's own rule (404 when not).
	"GET /v1/orgs/{org}/workspaces/{slug}": { policy: "org.member" },
	"GET /v1/orgs/{org}/github": { policy: "org.member" },
	"POST /v1/orgs/{org}/github/install-url": { policy: "org.admin", body: {} },
	"DELETE /v1/orgs/{org}/github/installations/{id}": { policy: "org.admin" },
	"GET /v1/orgs/{org}/github/repos": { policy: "org.member" },
	"GET /v1/orgs/{org}/repos": { policy: "org.member" },
	"POST /v1/orgs/{org}/repos": { policy: "org.member", body: { fullName: "northport/atlas" } },
	"POST /v1/orgs/{org}/repos/new": { policy: "org.member", body: { name: "new-repo", private: true } },
	"DELETE /v1/orgs/{org}/repos/{id}": { policy: "org.admin" },
	"PUT /v1/orgs/{org}/repos/{id}/pulls-to": { policy: "org.member", body: { parent: false } },
	// Past the gate it asks GitHub without a token.
	"POST /v1/orgs/{org}/repos/public": { policy: "org.member", body: { fullName: "northport/atlas" }, skipAllowed: true },

	"GET /v1/workspaces/{ws}": { policy: "ws.view" },
	"PATCH /v1/workspaces/{ws}": { policy: "ws.own", body: { deleteWorktreesWhenDone: true } },
	"GET /v1/orgs/{org}/projects": { policy: "org.member" },
	// New project (plan O, O4): no runner is connected, so an editor gets past the gate to a 409 runner_offline.
	"POST /v1/orgs/{org}/projects": { policy: "org.member", body: { name: "New", runnerId: "rnr_none" } },
	// The org home (plan O, O2): any member, over the projects they can open; editors reorder the cards.
	"GET /v1/orgs/{org}/home": { policy: "org.member" },
	"GET /v1/projects/{project}/home": { policy: "ws.view" },
	"PATCH /v1/orgs/{org}/projects/order": { policy: "org.member", body: { order: ["ws_none"] } },
	"GET /v1/orgs/{org}/project-templates": { policy: "org.member" },
	"POST /v1/orgs/{org}/project-templates": { policy: "org.admin", body: { name: "Authz template", parts: ["items", "docs"] } },
	"DELETE /v1/orgs/{org}/project-templates/{id}": { policy: "org.admin" },
	"POST /v1/projects/{project}/save-as-template": { policy: "ws.own", body: { name: "From authz" } },
	// Duplicate project: editors of the source; no runner is connected, so it ends at runner_not_found / runner_offline.
	"POST /v1/projects/{project}/duplicate": { policy: "ws.edit", body: { name: "Authz copy", runnerId: "rnr_none" } },
	"GET /v1/projects/{project}": { policy: "ws.view" },
	"PATCH /v1/projects/{project}": { policy: "ws.own", body: { colour: "teal" } },
	"POST /v1/projects/{project}/key-check": { policy: "ws.own", body: { key: "ASSET" } },
	"POST /v1/projects/{project}/migrations/retry": { policy: "ws.own" },
	"GET /v1/projects/{project}/layout": { policy: "ws.view" },
	"POST /v1/projects/{project}/layout/migrate": { policy: "ws.own", body: { rehearse: true } },
	"GET /v1/chats/{id}/run-location": { policy: "ws.view" },
	"GET /v1/chats/{id}/moves": { policy: "ws.view" },
	"POST /v1/chats/{id}/move": { policy: "ws.edit", body: { toRunnerId: "rnr_nope" } },
	"POST /v1/chats/{id}/move/cancel": { policy: "ws.edit" },
	"GET /v1/orgs/{org}/migrations": { policy: "org.owner" },
	"GET /v1/orgs/{org}/resolve": { policy: "org.member", query: "kind=workspace_slug&value=asset-library" },
	"DELETE /v1/workspaces/{ws}": { policy: "ws.own" },
	"POST /v1/workspaces/{ws}/retry": { policy: "ws.own" },
	"POST /v1/workspaces/{ws}/reset-files": { policy: "ws.own", skipAllowed: true },
	"POST /v1/workspaces/{ws}/archive": { policy: "ws.own", skipAllowed: true },
	"GET /v1/workspaces/{ws}/share": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/share/members/{userId}": { policy: "ws.own", body: { role: "editor" } },
	"POST /v1/workspaces/{ws}/share/invite": { policy: "ws.own", body: { email: "new@northport.dev", role: "viewer" } },
	"GET /v1/workspaces/{ws}/history": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/history/save": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/history/{sha}/revert": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/uploads": { policy: "ws.edit", body: { name: "a.png", size: 10 } },
	"POST /v1/workspaces/{ws}/uploads/{id}/complete": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/snapshot": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/terminals": { policy: "ws.edit" },
	// Without a runner of its own address the answer is 409 past the gate; a terminal ticket also needs edit (checked in direct.test.ts).
	"POST /v1/workspaces/{ws}/direct": { policy: "ws.view", body: { purpose: "file" } },
	"POST /v1/workspaces/{ws}/terminals": { policy: "ws.edit", body: {} },
	"DELETE /v1/workspaces/{ws}/terminals/{id}": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/repos": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/repos": { policy: "ws.edit", body: { repoId: "rpo_none" } },
	"PUT /v1/workspaces/{ws}/repos/{id}/read-only": { policy: "ws.edit", body: { readOnly: true } },
	"PUT /v1/workspaces/{ws}/repos/{id}/settings": { policy: "ws.edit", body: { isMain: false } },
	"POST /v1/workspaces/{ws}/repos/contribute": { policy: "ws.edit", body: { fullName: "northport/atlas" } },
	"POST /v1/workspaces/{ws}/repos/{id}/access-request": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/repo-access-requests": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/repo-access-requests/{rid}": { policy: "ws.own", body: { state: "dismissed" } },
	"POST /v1/workspaces/{ws}/repo-access-requests/{rid}/remind": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/logo": { policy: "ws.edit", body: { source: "upload", dataUrl: "data:image/png;base64,iVBORw0KGgo=" } },
	"DELETE /v1/workspaces/{ws}/logo": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/github/peek": { policy: "ws.view", query: "url=https%3A%2F%2Fgithub.com%2Fnorthport%2Fatlas%2Fpull%2F1", skipAllowed: true },
	"POST /v1/workspaces/{ws}/repos/{id}/fetch": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/repos/{id}/retry": { policy: "ws.edit" },
	"DELETE /v1/workspaces/{ws}/repos/{id}": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/workspaces/{ws}/repos/{id}/release": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/fs/files": { policy: "ws.view", query: fs },
	"GET /v1/workspaces/{ws}/fs/file": { policy: "ws.view", query: `${fs}&path=canvas/a.md` },
	"PUT /v1/workspaces/{ws}/fs/file": { policy: "ws.edit", query: `${fs}&path=canvas/a.md`, body: { content: "x" } },
	"POST /v1/workspaces/{ws}/fs/remove": { policy: "ws.edit", query: fs, body: { paths: ["canvas/gone.md"] }, skipAllowed: true },
	"GET /v1/workspaces/{ws}/fs/grep": { policy: "ws.view", query: `${fs}&q=todo` },
	"GET /v1/workspaces/{ws}/git/status": { policy: "ws.view", query: fs },
	"GET /v1/workspaces/{ws}/git/commits": { policy: "ws.view", query: fs },
	"GET /v1/workspaces/{ws}/git/diff-files": { policy: "ws.view", query: `${fs}&target=uncommitted` },
	"GET /v1/workspaces/{ws}/git/diff": { policy: "ws.view", query: `${fs}&target=uncommitted` },
	"POST /v1/workspaces/{ws}/git/commit": { policy: "ws.edit", query: wt, body: { message: "Save" } },
	"POST /v1/workspaces/{ws}/git/discard": { policy: "ws.edit", query: wt, body: { paths: ["a.txt"] } },
	"POST /v1/workspaces/{ws}/git/revert-hunk": { policy: "ws.edit", query: wt, body: { path: "a.txt", hunk: "@@ -1 +1 @@\n-a\n+b\n" } },
	"POST /v1/workspaces/{ws}/link-preview": { policy: "ws.edit", body: { url: "https://example.com/" } },
	"POST /v1/workspaces/{ws}/fs/transfer": { policy: "ws.edit", body: { from: { scope: "workspace", path: "canvas/a.md" }, to: { scope: "workspace" } } },
	"POST /v1/workspaces/{ws}/git/push": { policy: "ws.edit", query: wt, body: {} },
	"POST /v1/workspaces/{ws}/git/fetch": { policy: "ws.edit", query: wt, body: {} },
	"POST /v1/workspaces/{ws}/git/pull": { policy: "ws.edit", query: wt, body: {} },
	"POST /v1/workspaces/{ws}/git/update": { policy: "ws.edit", query: wt, body: {} },
	"POST /v1/workspaces/{ws}/git/abort": { policy: "ws.edit", query: wt, body: {} },
	"POST /v1/workspaces/{ws}/git/merge/start": { policy: "ws.edit", query: wt, body: {} },
	"POST /v1/workspaces/{ws}/git/merge/finish": { policy: "ws.edit", query: wt, body: {} },
	"GET /v1/workspaces/{ws}/git/conflicts": { policy: "ws.view", query: wt },
	"GET /v1/workspaces/{ws}/git/pr": { policy: "ws.view", query: wt },
	"POST /v1/workspaces/{ws}/git/pr": { policy: "ws.edit", query: wt, body: { title: "Bulk select" } },
	"POST /v1/workspaces/{ws}/git/pr/merge": { policy: "ws.edit", query: wt, body: {} },
	"GET /v1/workspaces/{ws}/code/worktrees": { policy: "ws.view", query: "container=bulk-select" },
	"POST /v1/workspaces/{ws}/code/commit": { policy: "ws.edit", body: { container: "bulk-select", message: "Save" } },
	"GET /v1/workspaces/{ws}/code/suggestions": { policy: "ws.view", query: wt },
	"POST /v1/workspaces/{ws}/code/suggestions": { policy: "ws.edit", query: wt, body: { path: "a.txt", startLine: 1, endLine: 1, before: "a", after: "b" } },
	"POST /v1/workspaces/{ws}/code/suggestions/{id}/accept": { policy: "ws.edit", query: wt },
	"POST /v1/workspaces/{ws}/code/suggestions/{id}/reject": { policy: "ws.edit", query: wt },
	"GET /v1/workspaces/{ws}/chat": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/doc-edits": { policy: "ws.view" },
	"POST /v1/doc-edits/{id}/accept": { policy: "ws.edit" },
	"POST /v1/doc-edits/{id}/undo": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/doc-edit-batches/{batch}/accept": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/chats": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/containers": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/containers": { policy: "ws.edit", body: { instructions: "Add bulk select." } },
	"GET /v1/workspaces/{ws}/containers/by-slug/{slug}": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/chat-logs": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/screenshots": { policy: "ws.edit", body: { mode: "url", url: "http://localhost:3000" } },
	"POST /v1/workspaces/{ws}/recordings": { policy: "ws.edit", body: { mode: "url", url: "http://localhost:3000" } },

	"GET /v1/chats/{id}": { policy: "ws.view" },
	"GET /v1/chats/{id}/messages": { policy: "ws.view", query: "before=10" },
	"POST /v1/chats/{id}/messages": { policy: "ws.edit", body: { text: "hello" } },
	"POST /v1/chats/{id}/fork": { policy: "ws.edit", body: { text: "hello" } },
	"POST /v1/chats/{id}/continue": { policy: "ws.edit", body: { text: "hello" } },
	// The chat's agent in a terminal: its owner's alone (an editor who is not gets 409 not_your_chat, past the gate).
	"POST /v1/chats/{id}/terminal": { policy: "ws.edit", body: {} },
	"DELETE /v1/chats/{id}/terminal": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/chats": { policy: "ws.edit" },
	"DELETE /v1/chats/{id}": { policy: "ws.edit" },
	"POST /v1/chats/{id}/clear": { policy: "ws.edit" },
	"DELETE /v1/chats/{id}/queue/{item}": { policy: "ws.edit" },
	"PATCH /v1/chats/{id}/queue/{item}": { policy: "ws.edit", body: { text: "hello again" } },
	"POST /v1/chats/{id}/queue/{item}/steer": { policy: "ws.edit" },
	"DELETE /v1/chats/{id}/queue": { policy: "ws.edit" },
	"POST /v1/chats/{id}/cancel": { policy: "ws.edit" },
	"POST /v1/chats/{id}/subagents/{subagentId}/stop": { policy: "ws.edit" },
	"POST /v1/chats/{id}/background/{processId}/stop": { policy: "ws.edit" },
	"POST /v1/chats/{id}/start-now": { policy: "ws.edit" },
	"POST /v1/chats/{id}/retry": { policy: "ws.edit" },
	"POST /v1/chats/{id}/resume-usage": { policy: "ws.edit" },
	"POST /v1/chats/{id}/resume": { policy: "ws.edit" },
	"GET /v1/chats/{id}/usage": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/runner-queue": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/retry-failed": { policy: "ws.edit" },

	"GET /v1/containers/{id}": { policy: "ws.view" },
	"PATCH /v1/containers/{id}": { policy: "ws.edit", body: { title: "Bulk select v2" } },
	// Sub-projects (sub-projects.test.ts): made by editors, listed for anyone who can see the project.
	"POST /v1/containers/{id}/children": { policy: "ws.edit", body: { items: [{ title: "Follow-up" }] }, skipAllowed: true },
	"GET /v1/containers/{id}/children": { policy: "ws.view" },
	"DELETE /v1/containers/{id}": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/containers/{id}/retry": { policy: "ws.edit" },
	"POST /v1/containers/{id}/unmanaged-worktrees/remove": { policy: "ws.edit", body: { path: "repos/none" }, skipAllowed: true },
	"POST /v1/containers/{id}/repos": { policy: "ws.edit", body: { repos: [{ repoId: "repo_none", mode: "worktree" }] } },
	"POST /v1/containers/{id}/start": { policy: "ws.edit", body: {} },
	"POST /v1/containers/{id}/stop": { policy: "ws.edit" },
	"POST /v1/containers/{id}/done": { policy: "ws.edit" },
	"POST /v1/containers/{id}/test-runs/{runId}/base": { policy: "ws.edit" },
	"POST /v1/containers/{id}/accept-criteria": { policy: "ws.edit" },
	"POST /v1/containers/{id}/criteria/skip": { policy: "ws.edit", body: { text: "Undo works" } },
	"POST /v1/containers/{id}/criteria/restore": { policy: "ws.edit", body: { text: "Undo works" } },
	"POST /v1/containers/{id}/close": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/containers/purge-closed": { policy: "ws.own" },
	"GET /v1/workspaces/{ws}/usage": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/containers/stop-runtime": { policy: "ws.own" },
	"GET /v1/workspaces/{ws}/processes": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/processes/kill": { policy: "ws.edit", body: { pid: 4242 } },
	"GET /v1/workspaces/{ws}/repos/{id}/branches": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/repos/{id}/pulls": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/repos/{id}/issues": { policy: "ws.view" },
	// Monitors (docs/monitors.md): viewers read; editors write and run. Ids resolve through the row's workspace.
	"GET /v1/workspaces/{ws}/monitors/environments": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/monitors/environments": { policy: "ws.edit", body: { name: "staging" } },
	"GET /v1/monitors/environments/{id}": { policy: "ws.view" },
	"PATCH /v1/monitors/environments/{id}": { policy: "ws.edit", body: { name: "production" } },
	"DELETE /v1/monitors/environments/{id}": { policy: "ws.edit", skipAllowed: true },
	"PUT /v1/monitors/environments/{id}/vars/{name}": { policy: "ws.edit", body: { value: "https://api.northport.dev", secret: false } },
	"DELETE /v1/monitors/environments/{id}/vars/{name}": { policy: "ws.edit", skipAllowed: true },
	// Actions (docs/public/features/actions.md): viewers read; editors change and run; owners change the settings.
	"GET /v1/workspaces/{ws}/actions": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/actions": { policy: "ws.edit", body: { title: "Vectorize menu" } },
	"GET /v1/actions/{id}": { policy: "ws.view" },
	"PATCH /v1/actions/{id}": { policy: "ws.edit", body: { toolDescription: "Menus to vector PDFs" } },
	"DELETE /v1/actions/{id}": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/actions/{id}/archive": { policy: "ws.edit", body: { archived: false } },
	"POST /v1/actions/{id}/pause": { policy: "ws.edit", body: { paused: false } },
	"POST /v1/actions/{id}/duplicate": { policy: "ws.edit" },
	"GET /v1/actions/{id}/versions": { policy: "ws.view" },
	"GET /v1/action-versions/{id}": { policy: "ws.view" },
	"POST /v1/action-versions/{id}/apply": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/action-versions/{id}/discard": { policy: "ws.edit", skipAllowed: true },
	"GET /v1/actions/{id}/files": { policy: "ws.view" },
	"GET /v1/actions/{id}/file": { policy: "ws.view", query: "path=action.yaml" },
	"POST /v1/actions/{id}/commit": { policy: "ws.edit", body: { branch: "edit/paper", files: [{ path: "run.py", content: "print(1)\n" }], message: "Letter paper" } },
	"POST /v1/actions/{id}/runs": { policy: "ws.edit", body: { inputs: {} } },
	"GET /v1/workspaces/{ws}/action-runs": { policy: "ws.view" },
	"GET /v1/action-runs/{id}": { policy: "ws.view" },
	"GET /v1/action-runs/{id}/log": { policy: "ws.view", query: "step=run" },
	"POST /v1/action-runs/{id}/approve": { policy: "ws.edit" },
	"POST /v1/action-runs/{id}/cancel": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/action-runs/{id}/diagnose": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/action-secrets": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/action-secrets": { policy: "ws.edit", body: { name: "ITCH_API_KEY" } },
	"PUT /v1/action-secrets/{id}": { policy: "ws.edit", body: { name: "STEAM_USER" } },
	"DELETE /v1/action-secrets/{id}": { policy: "ws.edit", skipAllowed: true },
	"GET /v1/workspaces/{ws}/action-toolbox": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/action-toolbox/tools": { policy: "ws.edit", body: { name: "steamcmd", script: "echo install" } },
	"DELETE /v1/workspaces/{ws}/action-toolbox/tools/{id}": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/workspaces/{ws}/action-toolbox/folders": { policy: "ws.edit", body: { path: "files/builds/" } },
	"DELETE /v1/workspaces/{ws}/action-toolbox/folders/{id}": { policy: "ws.edit", skipAllowed: true },
	"GET /v1/workspaces/{ws}/action-settings": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/action-settings": { policy: "ws.own", body: { maxParallel: 3 } },
	"POST /v1/workspaces/{ws}/action-settings/pull": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/action-tools": { policy: "ws.view" },
	"POST /v1/actions/{id}/chat": { policy: "ws.edit" },
	"POST /v1/actions/{id}/chats": { policy: "ws.edit", body: { chatId: "cht_none" }, skipAllowed: true },
	"GET /v1/workspaces/{ws}/monitors/flows": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/monitors/flows": { policy: "ws.edit", body: { name: "Checkout" } },
	"POST /v1/workspaces/{ws}/monitors/flows/import": { policy: "ws.edit", body: { format: "curl", source: "curl https://api.northport.dev/health" } },
	"GET /v1/monitors/flows/{id}": { policy: "ws.view" },
	"PATCH /v1/monitors/flows/{id}": { policy: "ws.edit", body: { name: "API health" } },
	"DELETE /v1/monitors/flows/{id}": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/monitors/flows/{id}/run": { policy: "ws.edit", body: {} },
	"POST /v1/monitors/flows/{id}/test-step": { policy: "ws.edit", body: { step: { id: "s", name: "Health", method: "GET", url: "https://api.northport.dev/health" } } },
	"GET /v1/monitors/flows/{id}/runs": { policy: "ws.view" },
	"GET /v1/monitors/runs/{id}": { policy: "ws.view" },
	// The token in the URL is the credential (asserted in apps/runner/src/monitors-stack.test.ts).
	"POST /v1/hooks/flows/{token}": { policy: "public" },
	"GET /v1/workspaces/{ws}/monitors/cron": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/monitors/cron": { policy: "ws.edit", body: { name: "Nightly backup", schedule: "0 3 * * *" } },
	"GET /v1/monitors/cron/{id}": { policy: "ws.view" },
	"PATCH /v1/monitors/cron/{id}": { policy: "ws.edit", body: { graceSeconds: 600 } },
	"DELETE /v1/monitors/cron/{id}": { policy: "ws.edit", skipAllowed: true },
	"GET /v1/monitors/cron/{id}/pings": { policy: "ws.view" },
	"GET /v1/monitors/cron/{id}/executions": { policy: "ws.view" },
	// Drafts and linked files: turning on and linking are edits; what waits and what is linked can be read.
	"POST /v1/monitors/flows/{id}/turn-on": { policy: "ws.edit" },
	"POST /v1/monitors/cron/{id}/turn-on": { policy: "ws.edit" },
	"POST /v1/monitors/environments/{id}/turn-on": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/monitors/turn-on": { policy: "ws.edit", body: { sheetId: null } },
	"GET /v1/workspaces/{ws}/monitors/waiting": { policy: "ws.view" },
	"GET /v1/monitors/flows/{id}/sources": { policy: "ws.view" },
	"POST /v1/monitors/flows/{id}/sources": { policy: "ws.edit", body: { repoId: "repo_none", path: "src/routes/health.ts" } },
	"POST /v1/monitors/flows/{id}/sources/confirm": { policy: "ws.edit" },
	"GET /v1/monitors/cron/{id}/sources": { policy: "ws.view" },
	"POST /v1/monitors/cron/{id}/sources": { policy: "ws.edit", body: { repoId: "repo_none", path: "jobs/backup.ts" } },
	"POST /v1/monitors/cron/{id}/sources/confirm": { policy: "ws.edit" },
	"GET /v1/monitors/environments/{id}/sources": { policy: "ws.view" },
	"POST /v1/monitors/environments/{id}/sources": { policy: "ws.edit", body: { repoId: "repo_none", path: ".env.example" } },
	"POST /v1/monitors/environments/{id}/sources/confirm": { policy: "ws.edit" },
	"DELETE /v1/monitors/sources/{id}": { policy: "ws.edit", skipAllowed: true },
	// Made by this project, and its merge into the workspace (no runner here: an editor gets past the gate to a 409).
	"POST /v1/containers/{id}/merge-outputs": { policy: "ws.edit", body: {} },
	// A project's report, kept on the API (none written yet: a 404 past the gate).
	"GET /v1/containers/{id}/report": { policy: "ws.view" },
	"POST /v1/containers/{id}/follow-ups/feedback": { policy: "ws.edit" },
	// Pings: the token in the URL is the credential (monitors-cron.test.ts).
	"GET /v1/ping/{token}": { policy: "public" },
	"POST /v1/ping/{token}": { policy: "public" },
	"GET /v1/ping/{token}/start": { policy: "public" },
	"POST /v1/ping/{token}/start": { policy: "public" },
	"GET /v1/ping/{token}/fail": { policy: "public" },
	"POST /v1/ping/{token}/fail": { policy: "public" },
	"GET /v1/workspaces/{ws}/insights/sources": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/insights/sources": { policy: "ws.edit", body: { name: "Shop", url: "postgres://reader:pw@db.northport.dev:5432/shop" } },
	"PATCH /v1/insights/sources/{id}": { policy: "ws.edit", body: { name: "Shop DB" } },
	"DELETE /v1/insights/sources/{id}": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/insights/sources/{id}/introspect": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/insights/boards": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/insights/boards": { policy: "ws.edit", body: { name: "Sales", sourceId: "@isrc" } },
	"GET /v1/insights/boards/{id}": { policy: "ws.view" },
	"PATCH /v1/insights/boards/{id}": { policy: "ws.edit", body: { refreshMinutes: 30 } },
	"DELETE /v1/insights/boards/{id}": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/insights/boards/{id}/ask": { policy: "ws.edit", body: { question: "How many orders today?" } },
	"POST /v1/insights/boards/{id}/refresh": { policy: "ws.edit" },
	"PATCH /v1/insights/cards/{id}": { policy: "ws.edit", body: { title: "Orders today" } },
	"DELETE /v1/insights/cards/{id}": { policy: "ws.edit", skipAllowed: true },
	"PATCH /v1/insights/cards/{id}/columns": { policy: "ws.edit", body: { columns: { total: "people" } } },
	"GET /v1/workspaces/{ws}/block-chats": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/block-chats": { policy: "ws.edit", body: { blockId: "blk_proto", title: "Checkout prototype" } },
	"GET /v1/workspaces/{ws}/stats": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/stats": { policy: "ws.edit", body: { blockId: "blk_stat", sourceId: "@isrc", question: "How many orders today?" } },
	"POST /v1/workspaces/{ws}/stats/run": { policy: "ws.edit", body: {} },
	"GET /v1/insights/cards/{id}": { policy: "ws.view" },
	"POST /v1/insights/cards/{id}/approve": { policy: "ws.edit", body: {} },
	"POST /v1/insights/cards/{id}/ask": { policy: "ws.edit", body: { question: "How much revenue today?" } },
	"POST /v1/insights/cards/{id}/run": { policy: "ws.edit" },
	"POST /v1/insights/cards/{id}/fix": { policy: "ws.edit", body: {} },
	"PUT /v1/workspaces/{ws}/quick-start": { policy: "ws.edit", body: { hidden: false } },
	"GET /v1/workspaces/{ws}/monitors/alert-channels": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/monitors/alert-channels": { policy: "ws.edit", body: { name: "On call", address: "oncall@northport.dev" } },
	"PATCH /v1/monitors/alert-channels/{id}": { policy: "ws.edit", body: { enabled: true } },
	"DELETE /v1/monitors/alert-channels/{id}": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/monitors/alert-channels/{id}/test": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/monitors/alerts": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/monitors/settings": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/monitors/settings": { policy: "ws.edit", body: { runRetentionDays: 30 } },
	"GET /v1/workspaces/{ws}/repos/{id}/tests/config": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/repos/{id}/tests/config": { policy: "ws.edit", body: { setup: "bun install --frozen-lockfile", commands: [{ name: "unit", run: "bun test", format: "bun-test", timeoutMin: 10 }] } },
	"GET /v1/workspaces/{ws}/repos/{id}/tests/baseline": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/repos/{id}/tests/baseline": { policy: "ws.edit" },
	"PUT /v1/workspaces/{ws}/repos/{id}/branch": { policy: "ws.edit", body: { branch: "main" } },
	"POST /v1/notifications/clear": { policy: "user" },
	"POST /v1/auth/2fa/totp/setup": { policy: "user" },
	"POST /v1/auth/2fa/totp/enable": { policy: "user", body: { code: "000000" }, skipAllowed: true },
	"POST /v1/auth/2fa/totp/disable": { policy: "user", body: { code: "000000" } },
	"POST /v1/auth/2fa/verify": { policy: "public", body: { challengeId: "nope", code: "000000" }, skipAllowed: true },
	"POST /v1/auth/2fa/email/send": { policy: "public", body: { challengeId: "nope" }, skipAllowed: true },
	"POST /v1/auth/2fa/email/setup": { policy: "user", skipAllowed: true },
	"POST /v1/auth/2fa/email/enable": { policy: "user", body: { code: "000000" }, skipAllowed: true },
	"POST /v1/auth/2fa/email/disable": { policy: "user", body: { password: "wrong-password" }, skipAllowed: true },
	"PUT /v1/auth/2fa/preferred": { policy: "user", body: { method: "email" }, skipAllowed: true },
	"GET /v1/auth/passkeys": { policy: "user" },
	"POST /v1/auth/passkeys/register/options": { policy: "user" },
	"POST /v1/auth/passkeys/register/verify": { policy: "user", body: { name: "Laptop", response: {} }, skipAllowed: true },
	"DELETE /v1/auth/passkeys/{id}": { policy: "user" },
	"POST /v1/auth/passkeys/login/options": { policy: "public", body: {} },
	"POST /v1/auth/passkeys/login/verify": { policy: "public", body: { ticket: "nope", response: { id: "x" } }, skipAllowed: true },
	"POST /v1/workspaces/{ws}/unarchive": { policy: "ws.own", body: {} },
	"GET /v1/orgs/{org}/usage": { policy: "org.admin" },
	"POST /v1/feedback": { policy: "user", body: { kind: "feature", title: "Video generation" } },
	"GET /v1/admin/feedback": { policy: "instance.admin" },
	// A workspace's feedback (docs/public/features/feedback-inbox.md): viewers read, editors write; a published form is public.
	"GET /v1/workspaces/{ws}/feedback": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/feedback": { policy: "ws.edit", body: { title: "Export to CSV" } },
	"PATCH /v1/workspaces/{ws}/feedback": { policy: "ws.edit", body: { ids: ["fbe_none"], status: "done" } },
	"POST /v1/workspaces/{ws}/feedback/take-back": { policy: "ws.edit", body: { token: "none" }, skipAllowed: true },
	"PATCH /v1/feedback-entries/{id}": { policy: "ws.edit", body: { status: "seen" } },
	"POST /v1/feedback-entries/{id}/links": { policy: "ws.edit", body: { kind: "prototype", id: "blk_prototype", title: "Bulk download" } },
	"DELETE /v1/feedback-entries/{id}": { policy: "ws.edit", skipAllowed: true },
	"GET /v1/workspaces/{ws}/feedback/settings": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/feedback/form": { policy: "ws.edit", body: { title: "Tell us what you think" } },
	"GET /v1/feedback-forms/{slug}": { policy: "public" },
	"POST /v1/feedback-forms/{slug}": { policy: "public", body: { title: "The export is slow" } },
	"GET /v1/admin/feedback/connection": { policy: "instance.admin" },
	"PUT /v1/admin/feedback/connection": { policy: "instance.admin", body: { workspaceId: null } },
	"GET /v1/admin/feedback/to-yard": { policy: "instance.admin" },
	"PUT /v1/admin/feedback/to-yard": { policy: "instance.admin", body: { on: false } },
	"GET /v1/feedback/destination": { policy: "user" },
	"POST /v1/containers/{id}/reopen": { policy: "ws.edit" },
	"POST /v1/containers/{id}/chat-log-block": { policy: "ws.edit" },
	"POST /v1/containers/{id}/push": { policy: "ws.edit" },
	// Renaming or removing a project's worktree would change what later rows use: only the refusals are checked.
	"POST /v1/containers/{id}/repos/{repo}/rename-branch": { policy: "ws.edit", body: { branch: "authz-renamed" }, skipAllowed: true },
	"POST /v1/containers/{id}/repos/{repo}/remove-worktree": { policy: "ws.edit", body: {}, skipAllowed: true },
	"POST /v1/containers/{id}/prs": { policy: "ws.edit", body: {} },
	"POST /v1/containers/{id}/merge": { policy: "ws.edit", body: {} },
	"GET /v1/workspaces/{ws}/merge-queue": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/merge-queue": {
		policy: "ws.edit",
		get body() {
			return { containerIds: [ids["id@containers"]] };
		},
	},
	"POST /v1/workspaces/{ws}/merge-queue/order": {
		policy: "ws.edit",
		get body() {
			return { containerIds: [ids["id@containers"]] };
		},
	},
	"DELETE /v1/workspaces/{ws}/merge-queue/{containerId}": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/merge-queue/{containerId}/retry": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/merge-queue/pause": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/merge-queue/resume": { policy: "ws.edit" },
	"POST /v1/containers/{id}/links": { policy: "ws.edit", body: { blockIds: ["blk_1"] } },
	"DELETE /v1/containers/{id}/links/{block}": { policy: "ws.edit" },
	"POST /v1/containers/{id}/context/forget": { policy: "ws.edit", body: { keys: ["chart:ent_authz"] } },
	"POST /v1/containers/{id}/follow-ups": { policy: "ws.edit", body: { linkId: "crp_none" } },
	"GET /v1/workspaces/{ws}/git/show": { policy: "ws.view", query: `${fs}&ref=main&path=README.md` },
	"POST /v1/workspaces/{ws}/git/revert": { policy: "ws.edit", query: wt, body: { sha: "abcdef1" } },
	"POST /v1/containers/{id}/attachments/from-origin": { policy: "ws.edit", body: { origin: "uploads/brief.pdf" } },
	"POST /v1/containers/{id}/sync-back": { policy: "ws.edit", body: { blockIds: ["blk_1"] } },
	"POST /v1/containers/{id}/discard-edits": { policy: "ws.edit", body: { blockIds: ["blk_1"] } },
	"GET /v1/workspaces/{ws}/comments": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/links": { policy: "ws.view", query: "ref=doc:doc_none" },
	"GET /v1/workspaces/{ws}/unread": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/subscriptions/{key}": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/subscriptions/{key}": { policy: "ws.view" },
	"DELETE /v1/workspaces/{ws}/subscriptions/{key}": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/subscriptions/{key}/seen": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/cycles": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/cycles": { policy: "ws.edit", body: { name: "Cycle 2", startsOn: "2026-01-05", endsOn: "2026-01-30" } },
	"POST /v1/workspaces/{ws}/cycles/import": { policy: "ws.edit", body: { name: "Imported", startsOn: "2026-01-05", endsOn: "2026-01-30", text: "area,goal\nFrontend,Ship it" } },
	"GET /v1/cycles/{id}": { policy: "ws.view" },
	"PATCH /v1/cycles/{id}": { policy: "ws.edit", body: { name: "Cycle 1b" } },
	"POST /v1/cycles/{id}/goals": { policy: "ws.edit", body: { area: "Backend", title: "Faster" } },
	"POST /v1/cycles/{id}/goals/order": { policy: "ws.edit", body: { ids: ["cgl_none"] }, skipAllowed: true },
	"PATCH /v1/cycle-goals/{id}": { policy: "ws.edit", body: { title: "Faster still" } },
	"DELETE /v1/cycle-goals/{id}": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/tasks": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/tasks": { policy: "ws.edit", body: { title: "Write it down" } },
	"GET /v1/workspaces/{ws}/tasks/{number}": { policy: "ws.view" },
	"GET /v1/tasks/{id}": { policy: "ws.view" },
	"PATCH /v1/tasks/{id}": { policy: "ws.edit", body: { status: "doing" } },
	"DELETE /v1/tasks/{id}": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/calendar": { policy: "ws.view", query: "from=2026-12-01&to=2026-12-31" },
	"POST /v1/workspaces/{ws}/calendar/entries": { policy: "ws.view", body: { title: "Dentist", startsAt: "2026-12-16T09:00:00Z", endsAt: "2026-12-16T10:00:00Z" } },
	"GET /v1/calendar-entries/{id}": { policy: "mine" },
	"PATCH /v1/calendar-entries/{id}": { policy: "mine", body: { title: "Moved" } },
	"DELETE /v1/calendar-entries/{id}": { policy: "mine", skipAllowed: true },
	"GET /v1/workspaces/{ws}/conversations": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/conversations": { policy: "ws.view", body: { kind: "channel", name: "design" } },
	"GET /v1/workspaces/{ws}/inbox": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/message-files": { policy: "ws.view" },
	"GET /v1/containers/{id}/conversation": { policy: "ws.view" },
	"GET /v1/conversations/{id}": { policy: "mine" },
	"GET /v1/conversations/{id}/messages": { policy: "mine" },
	"GET /v1/conversations/{id}/pins": { policy: "mine" },
	"GET /v1/conversations/{id}/search": { policy: "mine", query: "q=hello" },
	"POST /v1/conversations/{id}/messages": { policy: "mine", body: { body: "Hello" } },
	"POST /v1/conversations/{id}/read": { policy: "mine", body: { seq: 1 } },
	"GET /v1/conversation-messages/{id}": { policy: "mine" },
	"PATCH /v1/conversation-messages/{id}": { policy: "mine", body: { pinned: true } },
	"POST /v1/conversation-messages/{id}/reactions": { policy: "mine", body: { emoji: "👍" } },
	"DELETE /v1/conversation-messages/{id}": { policy: "mine" },
	// Proposals: through their card's conversation (here the member's own channel). Deciding is the project owner's.
	"PATCH /v1/agent-proposals/{id}": { policy: "mine", body: { payload: { title: "History page", description: "x", repos: [], context: [], reviewers: [], agent: "Claude" } } },
	"POST /v1/agent-proposals/{id}/confirm": { policy: "mine", skipAllowed: true },
	"POST /v1/agent-proposals/{id}/cancel": { policy: "mine", skipAllowed: true },
	"POST /v1/agent-proposals/{id}/decide": { policy: "mine", body: { decision: "approve", choice: "once" }, skipAllowed: true },
	"POST /v1/agent-proposals/{id}/undo": { policy: "mine", skipAllowed: true },
	"GET /v1/containers/{id}/summaries": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/links": { policy: "ws.edit", body: { to: "doc:doc_a", thing: "file:uploads/b.pdf" } },
	"DELETE /v1/links/{id}": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/comments": { policy: "ws.edit", body: { anchor: { kind: "block", blockId: "blk_none" }, body: "Looks good" } },
	"POST /v1/comment-threads/{id}/comments": { policy: "ws.edit", body: { body: "Agreed" } },
	"POST /v1/comment-threads/{id}/resolve": { policy: "ws.edit" },
	"POST /v1/comment-threads/{id}/reopen": { policy: "ws.edit" },
	// Only the author changes a comment and only the author or a workspace owner deletes it (comments.test.ts): here only strangers are checked.
	"PATCH /v1/comments/{id}": { policy: "ws.view", body: { body: "Edited" }, skipAllowed: true },
	"DELETE /v1/comments/{id}": { policy: "ws.view", skipAllowed: true },
	"POST /v1/comments/{id}/reactions": { policy: "ws.edit", body: { reaction: "thumbs-up" } },
	// Muting is the reader's own: anyone who reads the thread mutes it for themselves.
	"PUT /v1/comment-threads/{id}/mute": { policy: "ws.view", body: { muted: true } },
	"GET /v1/workspaces/{ws}/sheets": { policy: "ws.view" },
	// The sample sheet (a document of docs kept apart) is open to the whole workspace: renaming it takes edit rights; its access and members, and deleting, take an owner (or the creator).
	"PATCH /v1/sheets/{id}": { policy: "ws.edit", body: { name: "Dev" } },
	"DELETE /v1/sheets/{id}": { policy: "ws.own" },
	"GET /v1/workspaces/{ws}/library": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/docs/{doc}/share": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/docs/{doc}/share": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/docs/{doc}/share/reset": { policy: "ws.edit" },
	"DELETE /v1/workspaces/{ws}/docs/{doc}/share": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/doc-shares": { policy: "ws.view" },
	// Live docs (plan A33, A74): a download is for anyone who may read the doc; moving every doc's page, for owners.
	"GET /v1/workspaces/{ws}/docs/{doc}/export": { policy: "ws.view", query: "format=md" },
	"POST /v1/workspaces/{ws}/docs/move-to-live": { policy: "ws.own", body: { dryRun: true } },
	"GET /v1/workspaces/{ws}/entities": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/entities/search": { policy: "ws.view", query: "q=brief" },
	"POST /v1/workspaces/{ws}/entities": { policy: "ws.edit", body: { kind: "stat", components: { Title: { text: "Made in the authz test" } } } },
	"GET /v1/workspaces/{ws}/entities/{entity}": { policy: "ws.view" },
	"DELETE /v1/workspaces/{ws}/entities/{entity}": { policy: "ws.edit", skipAllowed: true },
	"PATCH /v1/workspaces/{ws}/entities/{entity}/components/{type}": { policy: "ws.edit", body: { data: { tags: ["authz"] } } },
	"POST /v1/workspaces/{ws}/entities/{entity}/embed": { policy: "ws.edit", body: { place: { key: "doc:authz", label: "Authz" }, as: "live" } },
	"POST /v1/workspaces/{ws}/context/preview": { policy: "ws.view", body: { context: [{ kind: "doc", id: "doc_authz" }], contextPaths: ["notes/a.md"], provider: "claude", model: "opus" } },
	"DELETE /v1/workspaces/{ws}/entities/{entity}/components/{type}": { policy: "ws.edit", skipAllowed: true },
	"GET /v1/workspaces/{ws}/mods": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/active-mods": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/mods/{mod}": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/mods/reload": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/mods": { policy: "ws.edit", body: { id: "authz-new", name: "Authz new" } },
	"PUT /v1/workspaces/{ws}/mods/{mod}/enabled": { policy: "ws.edit", body: { scope: "workspace", enabled: true } },
	// Settings › Features (spec D5): members read; org admins switch for the org (a project's owners switch for it).
	"GET /v1/orgs/{org}/features": { policy: "org.member" },
	"PUT /v1/orgs/{org}/features/{feature}": { policy: "org.admin", body: { enabled: true } },
	// Undo is idempotent and leaves nothing behind here (mods-fold.test.ts folds for real).
	"POST /v1/orgs/{org}/mods/fold": { policy: "org.admin", body: { mods: ["everything"], undo: true } },
	"POST /v1/workspaces/{ws}/mods/{mod}/drafts": { policy: "ws.edit", body: { summary: "Kinder rules", files: { "rules.md": "Be kind." } } },
	"POST /v1/workspaces/{ws}/mods/{mod}/drafts/{draft}/decision": { policy: "ws.edit", body: { decision: "refine", feedback: "Shorter" } },
	"POST /v1/workspaces/{ws}/mods/{mod}/restore": { policy: "ws.edit", body: { rev: 1 } },
	"POST /v1/workspaces/{ws}/mods/{mod}/update": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/mod-actions/{action}/run": { policy: "ws.view", body: {} },
	"POST /v1/workspaces/{ws}/mod-actions/{action}/approvals": { policy: "ws.view", body: {} },
	"GET /v1/workspaces/{ws}/mods/{mod}/kv/{key}": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/mods/{mod}/kv/{key}": { policy: "ws.view", body: { value: { status: ["todo"] } } },
	"GET /v1/workspaces/{ws}/mods/{mod}/kv": { policy: "ws.view" },
	"DELETE /v1/workspaces/{ws}/mods/{mod}/kv": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/mods/{mod}/runs": { policy: "ws.view" },
	// The sample mod has no field or mapping steps, so whoever gets through is told the step is unknown (mod-setup tests cover the rest).
	"PUT /v1/workspaces/{ws}/mods/{mod}/setup/{key}": { policy: "ws.edit", body: { value: { site: "authz" } }, skipAllowed: true },
	"GET /v1/workspaces/{ws}/mods/{mod}/reauth": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/mod-reauth": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/mods/{mod}/setup": { policy: "ws.view" },
	// The sample mod asks for nothing that needs consent (400 no_consent); mods-consent.test.ts allows one.
	"PUT /v1/workspaces/{ws}/mods/{mod}/consent": { policy: "org.admin", body: { allow: true }, skipAllowed: true },
	"PUT /v1/workspaces/{ws}/mods/{mod}/secrets/{name}": { policy: "ws.view", body: { scope: "person", value: "authz-secret-value" } },
	"DELETE /v1/workspaces/{ws}/mods/{mod}/secrets/{name}": { policy: "ws.view", query: "scope=person" },
	"POST /v1/workspaces/{ws}/mods/{mod}/oauth/{provider}/start": { policy: "ws.view", body: {} },
	"DELETE /v1/workspaces/{ws}/mods/{mod}/oauth/{provider}": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/mods/{mod}/webhooks": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/mods/{mod}/webhooks": { policy: "ws.edit", body: { system: "inbound", scope: "workspace" } },
	"POST /v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}/rotate": { policy: "ws.view", body: {} },
	"DELETE /v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}/events": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}/events/{event}/replay": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/mods/{mod}/report": { policy: "ws.view", body: {} },
	// These three ask GitHub, which the test cannot reach (mods-github.test.ts covers them against a fake).
	"POST /v1/workspaces/{ws}/mod-repos/inspect": { policy: "ws.view", body: { repo: "northport/authz-mods" }, skipAllowed: true },
	"POST /v1/workspaces/{ws}/mod-repos/install": { policy: "ws.view", body: { repo: "northport/authz-mods", for: "me" }, skipAllowed: true },
	"GET /v1/workspaces/{ws}/mod-repos/search": { policy: "ws.view", skipAllowed: true },

	"DELETE /v1/workspaces/{ws}/mods/{mod}": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/mods/{mod}/publish/plan": { policy: "ws.view", body: { repo: "northport/authz-mods" } },
	"POST /v1/workspaces/{ws}/mods/{mod}/publish": { policy: "ws.edit", body: { repo: "northport/authz-mods" } },
	"GET /v1/orgs/{org}/doc-shares": { policy: "org.admin" },
	"POST /v1/workspaces/{ws}/migrate-docs": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/docs/name-suggestions": { policy: "ws.edit", body: { text: "Which editor do we pick for the docs: a comparison of three." } },
	"GET /v1/workspaces/{ws}/conflicts": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/conflicts/{id}": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/conflicts/{id}/resolve": { policy: "ws.edit", body: { pick: "ours" } },
	"POST /v1/workspaces/{ws}/conflicts/{id}/ask-agent": { policy: "ws.edit" },

	// Private previews (docs/previews.md). No runner is connected: the list says nothing runs; opening needs the preview domain (a local instance has one).
	"GET /v1/containers/{id}/previews": { policy: "ws.view" },
	"POST /v1/containers/{id}/previews/{port}/open": { policy: "ws.view", body: {} },
	// Publishing a port (docs/previews.md, Publishing a port): any member; with no runner it is refused as having no hosting runner (409).
	"PUT /v1/containers/{id}/previews/{port}/publish": { policy: "ws.edit", body: { label: "web-5173", domain: "apps.test", visibility: "public", until: "process" } },
	"DELETE /v1/containers/{id}/previews/{port}/publish": { policy: "ws.edit" },

	// Remote runs (docs/runner.md → Remote runs): viewers read, editors pick a runner and start runs. With no runner
	// picked a run is refused as `409 needs_runner`, past the gate.
	"GET /v1/containers/{id}/needs": { policy: "ws.view" },
	"PUT /v1/containers/{id}/remote-runner": { policy: "ws.edit", body: { runnerId: null } },
	"DELETE /v1/containers/{id}/needs": { policy: "ws.edit" },
	// Runners a workspace allows (Workspace settings → Runners): viewers read; editors allow and remove. No such runner
	// is offered here, so a call past the gate ends in 404.
	"GET /v1/workspaces/{ws}/runners": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/runners/{runner}": { policy: "ws.edit", body: { containerId: null } },
	"DELETE /v1/workspaces/{ws}/runners/{runner}": { policy: "ws.edit" },
	"POST /v1/containers/{id}/remote-runs": { policy: "ws.edit", body: { command: "bun test" } },
	"GET /v1/containers/{id}/remote-runs": { policy: "ws.view" },
	"GET /v1/containers/{id}/remote-runs/{run}": { policy: "ws.view" },
	"POST /v1/containers/{id}/remote-runs/{run}/cancel": { policy: "ws.edit" },
	// Wave 21: a remote run's permission prompt. Only its approvers may answer: anyone else in the org gets 404 run_not_found.
	"GET /v1/orgs/{org}/remote-runs/pending": { policy: "org.member" },
	"POST /v1/orgs/{org}/remote-runs/{run}/decision": { policy: "org.member", body: { choice: "once" } },
	"GET /v1/orgs/{org}/remote-runs/grants": { policy: "org.member" },
	"DELETE /v1/orgs/{org}/remote-runs/grants/{grant}": { policy: "org.member" },

	// Apps (docs/hosting.md). No runner is connected: a call past the gate ends in 404 (no such app) or 409.
	"GET /v1/containers/{id}/apps": { policy: "ws.view" },
	"POST /v1/containers/{id}/apps/{repo}/{name}/start": { policy: "ws.edit", body: {} },
	"POST /v1/containers/{id}/apps/{repo}/{name}/stop": { policy: "ws.edit", body: {} },
	"POST /v1/containers/{id}/apps/{repo}/{name}/restart": { policy: "ws.edit", body: {} },
	"POST /v1/containers/{id}/apps/{repo}/{name}/rotate-link": { policy: "ws.edit", body: {} },
	"POST /v1/containers/{id}/apps/{repo}/{name}/terminal": { policy: "ws.edit" },
	"POST /v1/containers/{id}/apps/{repo}/{name}/reset": { policy: "ws.edit", body: { keepData: true } },
	"POST /v1/containers/{id}/apps/start": { policy: "ws.edit", body: {} },
	"POST /v1/containers/{id}/apps/stop": { policy: "ws.edit", body: {} },
	"POST /v1/containers/{id}/apps/reset": { policy: "ws.edit", body: {} },
	"GET /v1/containers/{id}/apps/{repo}/{name}/logs": { policy: "ws.view" },
	"GET /v1/containers/{id}/apps/{repo}/{name}/db/tables": { policy: "ws.edit" },
	"GET /v1/containers/{id}/apps/{repo}/{name}/db/rows": { policy: "ws.edit", query: "table=users" },
	"POST /v1/containers/{id}/apps/{repo}/{name}/db/query": { policy: "ws.edit", body: { sql: "select 1" } },
	"GET /v1/containers/{id}/apps/config/{repo}/{name}": { policy: "ws.view" },
	"PUT /v1/containers/{id}/apps/config/{repo}/{name}": { policy: "ws.edit", body: { spec: appSpec } },
	"DELETE /v1/containers/{id}/apps/config/{repo}/{name}": { policy: "ws.edit" },
	"POST /v1/containers/{id}/apps/config/{repo}/{name}/promote": { policy: "ws.edit" },
	"POST /v1/chats/{id}/messages/{messageId}/apps/{index}": { policy: "ws.edit", body: { layer: "workspace", name: "web", spec: appSpec } },
	"POST /v1/chats/{id}/messages/{messageId}/apps/{index}/skip": { policy: "ws.edit" },
	"POST /v1/chats/{id}/messages/{messageId}/monitors/{index}": { policy: "ws.edit", body: {} },
	"POST /v1/chats/{id}/messages/{messageId}/monitors/{index}/skip": { policy: "ws.edit" },
	"GET /v1/containers/{id}/apps/env": { policy: "ws.view" },
	"PUT /v1/containers/{id}/apps/env": { policy: "ws.edit", body: { entries: [{ name: "LOG_LEVEL", value: "debug" }] } },
	"GET /v1/containers/{id}/apps/{repo}/{name}/env": { policy: "ws.view" },
	"PUT /v1/containers/{id}/apps/{repo}/{name}/env/{var}": { policy: "ws.edit", body: { value: "debug" } },
	"DELETE /v1/containers/{id}/apps/{repo}/{name}/env/{var}": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/apps/{repo}/{name}/env": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/apps/{repo}/{name}/env/{var}": { policy: "ws.edit", body: { value: "s3cret-value", secret: true } },
	"DELETE /v1/workspaces/{ws}/apps/{repo}/{name}/env/{var}": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/apps": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/apps/{repo}/{name}": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/apps/{repo}/{name}": { policy: "ws.edit", body: { spec: appSpec } },
	"DELETE /v1/workspaces/{ws}/apps/{repo}/{name}": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/apps/{repo}/save-as-default": { policy: "org.admin" },
	"GET /v1/workspaces/{ws}/apps/settings": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/apps/settings": { policy: "ws.edit", body: { runnerId: null } },
	"GET /v1/workspaces/{ws}/apps/env": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/apps/env": { policy: "ws.edit", body: { entries: [{ name: "API_KEY", value: "s3cret-value", secret: true }] } },
	"GET /v1/orgs/{org}/repos/{repo}/apps": { policy: "org.member" },
	"PUT /v1/orgs/{org}/repos/{repo}/apps/{name}": { policy: "org.admin", body: { spec: appSpec } },
	"DELETE /v1/orgs/{org}/repos/{repo}/apps/{name}": { policy: "org.admin" },
	// Any signed-in person may ask; a host with no app of theirs is "not found".
	"POST /v1/hosted/auth/ticket": { policy: "user", body: { url: "https://web-bulk-select-atlas.preview.example.net/" } },

	// Routes that answer with something other than JSON are not in the OpenAPI document; they are listed here by hand.
	"GET /v1/workspaces/{ws}/file": { policy: "ws.view", query: "path=uploads/a.png" },
	"PUT /v1/workspaces/{ws}/uploads/{id}/content": { policy: "ws.edit" },
	"GET /v1/workspaces/{ws}/conflicts/{id}/file": { policy: "ws.view", query: "side=ours" },

	// Status pages (docs/public/features/status-pages.md): viewers read, editors write; ids resolve through the page's workspace.
	"GET /v1/workspaces/{ws}/status-pages": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/status-pages": { policy: "ws.edit", body: { title: "Another status page" } },
	"GET /v1/status-pages/{id}": { policy: "ws.view" },
	"PATCH /v1/status-pages/{id}": { policy: "ws.edit", body: { title: "Northport status" } },
	"DELETE /v1/status-pages/{id}": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/status-pages/{id}/components": { policy: "ws.edit", body: { name: "Website" } },
	"PATCH /v1/status-components/{id}": { policy: "ws.edit", body: { name: "API" } },
	"DELETE /v1/status-components/{id}": { policy: "ws.edit", skipAllowed: true },
	"GET /v1/workspaces/{ws}/incidents": { policy: "ws.view" },
	"GET /v1/status-pages/{id}/incidents": { policy: "ws.view" },
	"POST /v1/status-pages/{id}/incidents": { policy: "ws.edit", body: { title: "Slow search", body: "Searches are slow." } },
	"GET /v1/incidents/{id}": { policy: "ws.view" },
	"PATCH /v1/incidents/{id}": { policy: "ws.edit", body: { impact: "major" } },
	"DELETE /v1/incidents/{id}": { policy: "ws.edit", skipAllowed: true },
	"POST /v1/incidents/{id}/updates": { policy: "ws.edit", body: { status: "identified", body: "Found the cause." } },
	"GET /v1/incidents/{id}/postmortem": { policy: "ws.view" },
	"PUT /v1/incidents/{id}/postmortem": { policy: "ws.edit", body: { summary: "Search was slow." } },
	"POST /v1/incidents/{id}/postmortem/publish": { policy: "ws.edit" },
	// No runner: an editor gets past the gate and is told the workspace cannot run it (409).
	"POST /v1/incidents/{id}/drafts": { policy: "ws.edit", body: { kind: "brief" } },
	"GET /v1/incidents/{id}/drafts": { policy: "ws.view" },
	"GET /v1/incident-drafts/{id}": { policy: "ws.view" },
	// The first editor reviews or applies the sample draft; the next is told it already was (409).
	"POST /v1/incident-drafts/{id}/review": { policy: "ws.edit" },
	"POST /v1/incident-drafts/{id}/apply": { policy: "ws.edit", body: { fields: ["summary"] } },
	// The sample draft is a postmortem, so the allowed call is a 409.
	"POST /v1/incident-drafts/{id}/accept": { policy: "ws.edit", body: {} },
	"POST /v1/incident-drafts/{id}/discard": { policy: "ws.edit" },
	"GET /v1/status-pages/{id}/maintenance": { policy: "ws.view" },
	"POST /v1/status-pages/{id}/maintenance": { policy: "ws.edit", body: { title: "Upgrade", startsAt: "2030-01-01T00:00:00Z", endsAt: "2030-01-01T01:00:00Z" } },
	"PATCH /v1/maintenance/{id}": { policy: "ws.edit", body: { title: "Database upgrade" } },
	"DELETE /v1/maintenance/{id}": { policy: "ws.edit", skipAllowed: true },
	"GET /v1/status-pages/{id}/subscribers": { policy: "ws.view" },
	"DELETE /v1/status-subscribers/{id}": { policy: "ws.edit", skipAllowed: true },
	// Published pages are public; tokens in the links are the credential (status-pages.test.ts).
	"GET /v1/status/{slug}": { policy: "public" },
	"GET /v1/status/{slug}/history": { policy: "public" },
	"GET /v1/status/{slug}/incidents/{id}": { policy: "public" },
	"GET /v1/status/{slug}/summary.json": { policy: "public" },
	"GET /v1/status/{slug}/feed.atom": { policy: "public" },
	"GET /v1/status/{slug}/badge.svg": { policy: "public" },
	"POST /v1/status/{slug}/subscribe": { policy: "public", body: { email: "reader@example.com" } },
	"GET /v1/status/confirm/{token}": { policy: "public" },
	"GET /v1/status/unsubscribe/{token}": { policy: "public" },
	"POST /v1/status/unsubscribe/{token}": { policy: "public" },
	// A workspace's own apps (docs/hosting.md). No runner is connected: a call past the gate ends in 404 (no such app) or 409.
	"GET /v1/workspaces/{ws}/apps/view": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/apps/running": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/apps/{repo}/{name}/start": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/apps/{repo}/{name}/stop": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/apps/{repo}/{name}/restart": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/apps/{repo}/{name}/rotate-link": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/apps/{repo}/{name}/terminal": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/apps/{repo}/{name}/reset": { policy: "ws.edit", body: { keepData: true } },
	"POST /v1/workspaces/{ws}/apps/start": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/apps/stop": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/apps/reset": { policy: "ws.edit", body: {} },
	"GET /v1/workspaces/{ws}/apps/{repo}/{name}/logs": { policy: "ws.view" },
	// App environments of a workspace (docs/hosting.md, Environments): viewers see them, editors make and run them.
	"GET /v1/workspaces/{ws}/app-environments": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/app-environments": { policy: "ws.edit", body: { name: "QA" } },
	"PATCH /v1/workspaces/{ws}/app-environments/{env}": { policy: "ws.edit", body: { name: "Staging" } },
	"DELETE /v1/workspaces/{ws}/app-environments/{env}": { policy: "ws.edit", skipAllowed: true },
	"GET /v1/workspaces/{ws}/app-environments/{env}/view": { policy: "ws.view" },
	"POST /v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/start": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/stop": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/restart": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/reset": { policy: "ws.edit", body: { keepData: true } },
	"POST /v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/terminal": { policy: "ws.edit" },
	"POST /v1/workspaces/{ws}/app-environments/{env}/apps/start": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/app-environments/{env}/apps/stop": { policy: "ws.edit", body: {} },
	"POST /v1/workspaces/{ws}/app-environments/{env}/apps/reset": { policy: "ws.edit", body: {} },
	"GET /v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/logs": { policy: "ws.view" },
	"GET /v1/workspaces/{ws}/app-environments/{env}/env": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/app-environments/{env}/env": { policy: "ws.edit", body: { entries: [] } },
	"GET /v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/env": { policy: "ws.view" },
	"PUT /v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/env/{var}": { policy: "ws.edit", body: { value: "debug", secret: false } },
	"DELETE /v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/env/{var}": { policy: "ws.edit" },
	// More than one hosting domain per runner.
	"POST /v1/me/runners/{id}/hosting/domains": { policy: "mine", body: { domain: "more.my-pc.dev" } },
	"DELETE /v1/me/runners/{id}/hosting/domains/{domain}": { policy: "mine" },
	"POST /v1/orgs/{org}/runners/{id}/hosting/domains": { policy: "org.admin", body: { domain: "more.northport.dev" } },
	"DELETE /v1/orgs/{org}/runners/{id}/hosting/domains/{domain}": { policy: "org.admin" },
	"POST /v1/admin/runners/{id}/hosting/domains": { policy: "instance.admin", body: { domain: "more.official.example.net" } },
	"DELETE /v1/admin/runners/{id}/hosting/domains/{domain}": { policy: "instance.admin" },
	// Investigations: a question, its doc and the chat bound to it.
	"POST /v1/workspaces/{ws}/investigations": { policy: "ws.edit", body: { question: "Why are thumbnails regenerated on every deploy?" } },
	"GET /v1/workspaces/{ws}/investigations": { policy: "ws.view" },
	"POST /v1/investigations/{id}/continue": { policy: "ws.edit", body: { as: "work", suggestion: "Cache the thumbnails" } },
	// A running sign-in's CLI as a terminal: its person's own (no sign-in runs here, so the allowed call is a 409).
	"POST /v1/agent-accounts/{id}/login/terminal": { policy: "mine" },
	// Saved views and pins (plan W, W5): a personal view is its person's alone; pins likewise.
	"GET /v1/orgs/{org}/views": { policy: "org.member" },
	"POST /v1/orgs/{org}/views": { policy: "org.member", body: { name: "Mine", app: "items" } },
	"PATCH /v1/views/{id}": { policy: "mine", body: { name: "Renamed" } },
	"DELETE /v1/views/{id}": { policy: "mine" },
	"GET /v1/orgs/{org}/pins": { policy: "org.member" },
	// The shell's counts (plan F38): any member, only over the projects they can open.
	"GET /v1/orgs/{org}/counts": { policy: "org.member", query: "scope=all" },
	"POST /v1/orgs/{org}/pins": { policy: "org.member", body: { entityKey: "item:itm_authz" } },
	"POST /v1/pins/reorder": { policy: "org.member" },
	"DELETE /v1/pins/{id}": { policy: "mine" },
	// The inbox (plan W, W27/W30): an org-wide thread filed in the project; changing it needs project edit rights.
	"GET /v1/orgs/{org}/inbox": { policy: "org.member" },
	"GET /v1/inbox/{thread}": { policy: "org.member" },
	"PATCH /v1/inbox/{thread}": { policy: "ws.edit", body: { labels: ["client"] } },
	"POST /v1/inbox/{thread}/read": { policy: "org.member" },
	"POST /v1/inbox/{thread}/unread": { policy: "org.member" },
	"POST /v1/inbox/{thread}/archive": { policy: "org.member" },
	"POST /v1/inbox/{thread}/unarchive": { policy: "org.member" },
	"POST /v1/inbox/{thread}/snooze": { policy: "org.member", body: { until: "2099-01-01T08:00:00Z" } },
	"POST /v1/inbox/{thread}/unsnooze": { policy: "org.member" },
	"POST /v1/inbox/{thread}/folder": { policy: "org.member", body: { folderId: null } },
	// Threads the caller cannot see are skipped, not refused.
	"POST /v1/inbox/bulk": { policy: "user" },
	"POST /v1/inbox/{thread}/offers/{offer}": { policy: "ws.edit", body: {} },
	// Not a mail thread: the allowed call is a 409.
	"POST /v1/inbox/{thread}/reply": { policy: "ws.edit", body: { body: "Thanks!" } },
	"POST /v1/inbox/{thread}/item": { policy: "ws.edit", body: {} },
	"POST /v1/inbox/{thread}/links": { policy: "ws.edit", body: { add: ["run:run_x"] } },
	"GET /v1/orgs/{org}/inbox/sources": { policy: "org.admin" },
	"POST /v1/orgs/{org}/inbox/sources": { policy: "org.admin", body: { name: "Support", address: "support@mail.northport.dev" } },
	"PATCH /v1/inbox/sources/{id}": { policy: "org.admin", body: { name: "Help" } },
	"DELETE /v1/inbox/sources/{id}": { policy: "org.admin" },
	"GET /v1/orgs/{org}/inbox/rules": { policy: "org.admin" },
	"POST /v1/orgs/{org}/inbox/rules": { policy: "org.admin", body: { match: { senderDomain: "client.example" }, actions: { label: "client" } } },
	"PATCH /v1/inbox/rules/{id}": { policy: "org.admin", body: { enabled: false } },
	"DELETE /v1/inbox/rules/{id}": { policy: "org.admin" },
	"POST /v1/inbox/rules/test": { policy: "org.admin" },
	"POST /v1/inbox/rules/preview": { policy: "org.admin" },
	"POST /v1/inbox/{thread}/chat": { policy: "ws.edit" },
	"PATCH /v1/inbox/folders/{id}": { policy: "mine", body: { name: "Mine too" } },
	// Ask (plan W, W39): the caller's own Ask conversation; promoting it is the owner's alone.
	"POST /v1/orgs/{org}/ask": { policy: "org.member", body: { lookingAt: [{ ref: "item:ENG-1", title: "Fix login" }] } },
	"POST /v1/ask/{id}/promote": { policy: "mine", body: { title: "Login questions" } },
	"GET /v1/orgs/{org}/inbox/folders": { policy: "org.member" },
	"POST /v1/orgs/{org}/inbox/folders": { policy: "org.member", body: { name: "Later" } },
	"DELETE /v1/inbox/folders/{id}": { policy: "mine" },
	// Org-scoped conversations (plan W, W34): the member's own channel; agents are one's own accounts.
	"GET /v1/orgs/{org}/conversations": { policy: "org.member" },
	"POST /v1/orgs/{org}/conversations": { policy: "org.member", body: { kind: "channel", name: "general" } },
	"PATCH /v1/conversations/{id}": { policy: "mine", body: { description: "Design talk" } },
	"GET /v1/conversations/{id}/agents": { policy: "mine" },
	"POST /v1/conversations/{id}/agents": { policy: "mine" },
	"DELETE /v1/conversations/{id}/agents/{account}": { policy: "mine" },
	"PATCH /v1/conversations/{id}/me": { policy: "mine", body: { muted: false } },
	// Leaving takes the member out of the channel later rows read.
	"DELETE /v1/conversations/{id}/me": { policy: "mine", skipAllowed: true },
	// Items (plan W, W2): read with the project, written by its editors; a key resolves only inside the org.
	"GET /v1/orgs/{org}/items": { policy: "org.member" },
	"GET /v1/projects/{project}/items": { policy: "ws.view" },
	"POST /v1/projects/{project}/items": { policy: "ws.edit", body: { title: "Authz item" } },
	"POST /v1/projects/{project}/items/import": { policy: "ws.edit", body: { text: "title\nAuthz imported" } },
	"GET /v1/orgs/{org}/items/{ref}": { policy: "ws.view" },
	"PATCH /v1/items/{id}": { policy: "ws.edit", body: { priority: "high" } },
	"GET /v1/items/{id}/description/versions": { policy: "ws.view" },
	// Labels (w18 F2): anyone in the org reads them; a project's label is changed by those who edit the project.
	"GET /v1/orgs/{org}/labels": { policy: "org.member" },
	"POST /v1/orgs/{org}/labels": { policy: "ws.edit", body: { name: "Authz label", projectId: "set in beforeAll" } },
	"PATCH /v1/labels/{id}": { policy: "ws.edit", body: { color: 3 } },
	"DELETE /v1/labels/{id}": { policy: "ws.edit" },
	"POST /v1/items/{id}/move-project": { policy: "ws.edit" },
	"DELETE /v1/items/{id}": { policy: "ws.edit" },
	"POST /v1/items/{id}/restore": { policy: "ws.edit" },
	// Moves, relations and work (plan W, W3/W4): a move never starts an agent; Start work is the only way to.
	"POST /v1/items/{id}/move": { policy: "ws.edit", body: { status: null } },
	"GET /v1/items/{id}/relations": { policy: "ws.view" },
	// The item's people conversation (W10): everyone who can see its project.
	"GET /v1/items/{id}/conversation": { policy: "ws.view" },
	"POST /v1/items/{id}/relations": { policy: "ws.edit" },
	"DELETE /v1/relations/{id}": { policy: "ws.edit" },
	"POST /v1/items/{id}/start": { policy: "ws.edit", body: { queue: "next_free" } },
	"POST /v1/items/{id}/stop": { policy: "ws.edit" },
	"POST /v1/items/{id}/hand": { policy: "ws.edit" },
	"POST /v1/items/{id}/plan/approve": { policy: "ws.edit" },
	"POST /v1/items/{id}/plan/request-changes": { policy: "ws.edit", body: { note: "Smaller steps" } },
	"GET /v1/projects/{project}/queue": { policy: "ws.view" },
	"DELETE /v1/queue/{id}": { policy: "ws.edit" },
	"POST /v1/projects/{project}/queue/reorder": { policy: "ws.edit" },
	// The runs index (plan W, W40): org members see the runs of the projects they can open.
	"GET /v1/orgs/{org}/runs": { policy: "org.member" },
	"GET /v1/orgs/{org}/runs/kpis": { policy: "org.member" },
	"GET /v1/orgs/{org}/runs/export": { policy: "org.member" },
	"GET /v1/runs/{id}": { policy: "ws.view" },
	"GET /v1/runs/{id}/detail": { policy: "ws.view" },
	"GET /v1/runs/{id}/artifact": { policy: "ws.view", query: "path=out.txt" },
	"POST /v1/runs/{id}/fix": { policy: "ws.edit", body: { kind: "retry" } },
	"GET /v1/projects/{project}/objects": { policy: "ws.view" },
	"POST /v1/projects/{project}/objects": { policy: "ws.edit", body: { kind: "proto", title: "Authz prototype" } },
	"GET /v1/objects/{id}": { policy: "ws.view" },
	"GET /v1/objects/{id}/tree": { policy: "ws.view" },
	"GET /v1/objects/{id}/file": { policy: "ws.view", query: "path=prototype.json" },
	"PUT /v1/objects/{id}/file": { policy: "ws.edit", query: "path=prototype.json", body: { content: "{}" } },
	"POST /v1/objects/{id}/rename": { policy: "ws.edit", body: { name: "renamed" } },
	"POST /v1/objects/{id}/trash": { policy: "ws.edit" },
	"POST /v1/objects/{id}/restore": { policy: "ws.edit" },
	// Files, history and trash (plan A6, A12): read with the project, changed by its editors. No runner: 409.
	"GET /v1/projects/{project}/files": { policy: "ws.view", query: "path=shed&hidden=1" },
	"GET /v1/projects/{project}/files/trash": { policy: "ws.view" },
	"POST /v1/projects/{project}/files/trash": { policy: "ws.edit", body: { paths: ["shed/old.md"] } },
	"POST /v1/projects/{project}/files/restore": { policy: "ws.edit", body: { ids: ["old.md-1767000000000"] } },
	"POST /v1/projects/{project}/files/trash/purge": { policy: "ws.edit", body: { ids: ["old.md-1767000000000"] } },
	"POST /v1/projects/{project}/files/folder": { policy: "ws.edit", body: { path: "shed/new" } },
	"POST /v1/projects/{project}/files/move": { policy: "ws.edit", body: { moves: [{ from: "shed/old.md", to: "shed/new.md" }] } },
	"GET /v1/projects/{project}/files/copies": { policy: "ws.view", query: "path=shed/old.md" },
	// Keep on this Mac and Reveal: on the member's own computer (its machine id is filled in below); anyone else's is a 404. Reveal ends at 409 runner_offline.
	"PUT /v1/projects/{project}/files/keep": { policy: "mine", body: { machineId: "", path: "shed", keep: true } },
	"POST /v1/projects/{project}/files/reveal": { policy: "mine", body: { machineId: "", path: "shed/old.md" } },
	"GET /v1/projects/{project}/files/versions": { policy: "ws.view", query: "path=shed/old.md" },
	"GET /v1/projects/{project}/files/versions/content": { policy: "ws.view", query: "path=shed/old.md&version=0123456789abcdef0123456789abcdef01234567" },
	"POST /v1/projects/{project}/files/versions/restore": { policy: "ws.edit", body: { path: "shed/old.md", version: "0123456789abcdef0123456789abcdef01234567" } },
	"GET /v1/projects/{project}/files/thumb": { policy: "ws.view", query: "path=shed/a.png&size=256" },
	"POST /v1/projects/{project}/files/object": { policy: "ws.view", body: { path: "shed/a.png" } },
	"POST /v1/projects/{project}/files/attach": { policy: "ws.edit", body: { item: "itm_authz", paths: ["shed/a.png"] } },
	"POST /v1/projects/{project}/files/detach": { policy: "ws.edit", body: { links: ["lnk_authz"] } },
	"GET /v1/projects/{project}/history": { policy: "ws.view" },
	"GET /v1/projects/{project}/history/{commit}/diff": { policy: "ws.view" },
	"POST /v1/projects/{project}/history/{commit}/revert": { policy: "ws.edit", body: { mode: "revert" } },
	// Hosted apps (plan A68, A69): the project's, the org's (only projects the caller can open), and deploys by editors.
	"GET /v1/projects/{project}/apps": { policy: "ws.view" },
	"POST /v1/projects/{project}/apps": { policy: "ws.edit", body: { runsOn: "set in beforeAll", subdomain: "authz-demo", access: "link", persistence: "keep" } },
	"GET /v1/orgs/{org}/apps": { policy: "org.member" },
	"GET /v1/apps/{id}": { policy: "ws.view" },
	"GET /v1/apps/{id}/uptime": { policy: "ws.view" },
	"POST /v1/apps/{id}/deploy": { policy: "ws.edit", body: { runsOn: "set in beforeAll", subdomain: "authz-app", access: "org", persistence: "none" } },
	"POST /v1/apps/{id}/stop": { policy: "ws.edit" },
	// Running them on their runner (A72): restart, wake, move, logs, deploys; `/open-app`'s gate and password unlock (A70).
	"POST /v1/apps/{id}/restart": { policy: "ws.edit" },
	"POST /v1/apps/{id}/wake": { policy: "ws.edit" },
	"POST /v1/apps/{id}/move": { policy: "ws.edit", body: { runnerId: "set in beforeAll" }, skipAllowed: true },
	"POST /v1/apps/{id}/move-project": { policy: "ws.edit", body: { projectId: "nope" }, skipAllowed: true },
	"GET /v1/apps/{id}/logs": { policy: "ws.view" },
	"GET /v1/apps/{id}/deploys": { policy: "ws.view" },
	// The app page's Config, Ports and Data tabs (A71): its app.yaml, read on the runner.
	"GET /v1/apps/{id}/config": { policy: "ws.view" },
	"GET /v1/hosted/apps/gate": { policy: "public", query: "url=https%3A%2F%2Fnope.example.net%2F" },
	// A wrong password is refused with 403 (hosted-apps.test.ts).
	"POST /v1/hosted/apps/unlock": { policy: "public", body: { url: "https://nope.example.net/", password: "nope" }, skipAllowed: true },
	"GET /v1/hosting/subdomains/{sub}/available": { policy: "org.member", query: "org=set-in-beforeAll" },
	"GET /v1/projects/{project}/photos": { policy: "ws.view" },
	"POST /v1/projects/{project}/photos/scan": { policy: "ws.edit" },
	"GET /v1/photos/{id}": { policy: "ws.view" },
	"GET /v1/photos/{id}/thumb": { policy: "ws.view" },
	"POST /v1/photos/{id}/edit": { policy: "ws.edit", body: { caption: "North wall" } },
	"POST /v1/photos/{id}/favourite": { policy: "ws.view", body: { favourite: true } },
	"DELETE /v1/photos/{id}": { policy: "ws.edit" },
	"POST /v1/photos/{id}/restore": { policy: "ws.edit" },
	"GET /v1/projects/{project}/albums": { policy: "ws.view" },
	"POST /v1/projects/{project}/albums": { policy: "ws.edit", body: { title: "Site visit" } },
	"PATCH /v1/albums/{id}": { policy: "ws.edit", body: { smartQuery: { kind: "photo" } } },
	"POST /v1/albums/{id}/share": { policy: "ws.edit", body: { groupId: null } },
	// A42: an album's photos, read with the project (guests see shared ones only), changed by editors.
	"GET /v1/albums/{id}/photos": { policy: "ws.view" },
	"POST /v1/albums/{id}/photos": { policy: "ws.edit", body: { add: ["photos/a.jpg"] } },
	// Wave 17: the research library. A row is reached through its home project (or a project it is shared with).
	"GET /v1/projects/{project}/research": { policy: "ws.view" },
	"GET /v1/orgs/{org}/research": { policy: "org.member" },
	"POST /v1/projects/{project}/research": { policy: "ws.edit", body: { title: "Shadow maps", layer: "topic", category: "Rendering/Shadows" } },
	"GET /v1/research/{id}": { policy: "ws.view" },
	"PATCH /v1/research/{id}": { policy: "ws.edit", body: { tags: ["shadows"] } },
	"PUT /v1/research/{id}/share": { policy: "ws.edit", body: { scope: "project" } },
	"POST /v1/research/{id}/move-to-org": { policy: "ws.edit" },
	"POST /v1/research/{id}/uses": { policy: "ws.edit", body: {} },
	"PUT /v1/research/{id}/sources": { policy: "ws.edit", body: { sources: [{ title: "GPU Gems 3, chapter 10", url: "https://example.com/gems" }] } },
	"POST /v1/research/{id}/examples": { policy: "ws.edit", body: { kind: "scene", title: "Cascades" } },
	"GET /v1/research/examples/{id}": { policy: "ws.view" },
	"GET /v1/research/examples/{id}/file": { policy: "ws.view", query: "path=example.json" },
	"POST /v1/research/{id}/refresh": { policy: "ws.edit", body: { start: false } },
	"POST /v1/projects/{project}/research/requests": { policy: "ws.edit", body: { topic: "Cascaded shadow maps", start: false } },
	// A32: a doc turned into an item and its work, or an issue from a selection.
	"POST /v1/projects/{project}/docs/{doc}/start-work": { policy: "ws.edit", body: { kind: "plan" } },
	"POST /v1/projects/{project}/docs/{doc}/issue-from-selection": { policy: "ws.edit", body: { quote: "Record in stereo" } },
	// A60: an agent drafts an automation; its file changes are read with the project.
	"POST /v1/projects/{project}/automations/draft": { policy: "ws.edit", body: { prompt: "Check the site every hour" } },
	"GET /v1/automations/{id}/changes": { policy: "ws.view" },
	// Comments on any object (plan D, DM16): read with the object's project, written by its editors.
	"GET /v1/objects/{id}/comments": { policy: "ws.view" },
	"POST /v1/objects/{id}/comments": { policy: "ws.edit", body: { body: "On the prototype" } },
	"POST /v1/objects/{id}/prototype/refine": { policy: "ws.edit", body: { prompt: "Tighten the sign-up" } },
	"POST /v1/objects/{id}/prototype/implement": { policy: "ws.edit", body: {} },
	"POST /v1/objects/{id}/prototype/items": { policy: "ws.edit", body: { threadIds: ["cth_missing"] }, skipAllowed: true },
	// Automations (A54, DM20): the project's index, read with the project.
	"GET /v1/projects/{project}/automations": { policy: "ws.view" },
	"POST /v1/projects/{project}/automations/write-bundles": { policy: "ws.edit" },
	"GET /v1/automations/{id}": { policy: "ws.view" },
	// A58: the flow editor makes automations and saves their flows with edit access.
	"POST /v1/projects/{project}/automations": { policy: "ws.edit", body: { flow: { schema: "yard/flow@1", name: "authz-made", title: "Made", steps: [{ id: "a", name: "A", type: "script", run: "true" }] } } },
	"PUT /v1/automations/{id}/flow": { policy: "ws.edit", body: { flow: { schema: "yard/flow@1", name: "authz-made", title: "Saved", steps: [{ id: "a", name: "A", type: "script", run: "true" }] } } },
	// A55, A56, A62: runs, triggers, health and import. No runner: a call that gets through ends in runner_offline.
	"GET /v1/projects/{project}/automations/health": { policy: "ws.view" },
	"POST /v1/projects/{project}/automations/import": { policy: "ws.edit", body: { format: "curl", source: "curl https://example.com/health", dryRun: true } },
	"POST /v1/automations/{id}/run": { policy: "ws.edit", body: { test: true } },
	"GET /v1/automations/{id}/runs": { policy: "ws.view" },
	"POST /v1/automations/{id}/enabled": { policy: "ws.edit", body: { enabled: true } },
	"GET /v1/automations/{id}/triggers": { policy: "ws.edit" },
	// A57, A61: the agent tools are read with the project; moving to another runner needs edit.
	"GET /v1/projects/{project}/automations/tools": { policy: "ws.view" },
	"POST /v1/automations/{id}/move": { policy: "ws.edit", body: { runnerId: null } },
	"GET /v1/automation-runs/{run}": { policy: "ws.view" },
	"POST /v1/automation-runs/{run}/stop": { policy: "ws.edit" },
	"POST /v1/automation-runs/{run}/resume": { policy: "ws.edit" },
	"POST /v1/hooks/automations/{token}": { policy: "public" },
	// Search and mentions (DM15): any member; results are filtered to what each may open (object-search.test.ts).
	"GET /v1/orgs/{org}/search": { policy: "org.member", query: "q=authz" },
	"POST /v1/orgs/{org}/mentions/resolve": { policy: "org.member", body: { text: "@owner #NP-1" } },
	"POST /v1/orgs/{org}/objects/resolve": { policy: "org.member", body: { ids: ["obj_authz"] } },
	"GET /v1/orgs/{org}/backlinks": { policy: "org.member", query: "object=obj_authz" },
	// The login vault (DM39): org admins, never with a key.
	"GET /v1/orgs/{org}/vault/logins": { policy: "org.admin" },
	"POST /v1/orgs/{org}/vault/logins": { policy: "org.admin", body: { domain: "app.example.com", label: "Authz login" } },
	"POST /v1/vault/logins/{id}/session": { policy: "org.admin", body: { sealed: { id: "sec_authzsession", sealed: "not-an-envelope" } } },
	"DELETE /v1/vault/logins/{id}": { policy: "org.admin" },
};

// A `/v1/projects/{ws}/…` alias (v1/project-aliases.ts) is the same route: it shares the row of the one it aliases.
for (const [key, route] of Object.entries(ROUTES)) {
	const [method, path] = key.split(" ") as [string, string];
	const alias = projectAliasOf(path);
	if (alias) ROUTES[`${method} ${alias}`] = route;
}

/** Not in the document and not behind a session: each authenticates its caller another way. */
const SELF_AUTHENTICATING = [
	"GET /v1/github/app/installed", // single-use signed state
	"GET /v1/github/oauth/callback", // single-use signed state
	"GET /v1/mods/oauth/callback", // single-use state, bound to the browser that started it
	"POST /v1/github/webhook", // HMAC signature
	"POST /v1/hooks/{id}", // a mod webhook: its own signature (HMAC, Stripe, Jira JWT)
	"GET /v1/test/outbox", // only mounted with YARD_TEST_ENDPOINTS
];

/** 404s that mean "you may not know this exists", as opposed to "the thing you named is not there". */
const HIDDEN = new Set(["action_not_found", "version_not_found", "secret_not_found", "flow_not_found", "run_not_found", "environment_not_found", "channel_not_found", "cron_not_found", "source_not_found", "board_not_found", "card_not_found", "status_page_not_found", "incident_not_found", "component_not_found", "maintenance_not_found", "draft_not_found", "feedback_not_found", "sheet_not_found", "org_not_found", "workspace_not_found", "chat_not_found", "container_not_found", "agent_account_not_found", "runner_not_found", "goal_not_found", "conversation_not_found", "cycle_not_found", "task_not_found", "calendar_entry_not_found", "message_not_found", "proposal_not_found", "rule_not_found", "not_found", "view_not_found", "pin_not_found", "thread_not_found", "offer_not_found", "folder_not_found", "item_not_found", "object_not_found", "relation_not_found", "queue_entry_not_found", "project_not_found", "photo_not_found", "album_not_found", "automation_not_found", "login_not_found", "research_not_found", "example_not_found", "label_not_found"]);

let t: TestApp;
const people = {} as Record<Exclude<Actor, "anon">, TestUser>;
const ids: Record<string, string> = {};

beforeAll(async () => {
	// Nothing here may reach the real GitHub.
	t = await createTestApp({ GITHUB_API_URL: "http://127.0.0.1:9", GITHUB_WEB_URL: "http://127.0.0.1:9" });
	const { db } = t.deps;
	/** Inserts one row; its id. */
	const add = async <T extends PgTable & { id: PgColumn }>(table: T, values: T["$inferInsert"]) => ((await db.insert(table).values(values as never).returning({ id: table.id })) as { id: string }[])[0]!.id;
	const owner = await t.signUp("owner@northport.dev", "Owner");
	const orgId = await t.createOrg(owner, "Northport");
	people.admin = await t.addMember(owner, orgId, "admin@northport.dev", undefined, "admin");
	people.member = await t.addMember(owner, orgId, "member@northport.dev");
	people.viewer = await t.addMember(owner, orgId, "viewer@northport.dev");
	const spare = await t.addMember(owner, orgId, "spare@northport.dev");
	people.outsider = await t.signUp("outsider@elsewhere.dev");
	await t.createOrg(people.outsider, "Elsewhere");

	const ws = await t.addWorkspace(orgId, owner, { slug: "asset-library", name: "Asset library" });
	const member = people.member.id;
	await db.insert(workspaceMember).values({ workspaceId: ws, userId: people.viewer.id, role: "viewer" });
	const rp = await add(repo, { orgId, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" });
	await db.insert(workspaceRepo).values({ workspaceId: ws, repoId: rp, status: "ready" });
	const wag = await add(workspaceAgent, { workspaceId: ws, provider: "claude", name: "Claude Code", position: 0 });
	ids["id@crew-rules"] = ids["rule@crew"] = await add(crewRule, { workspaceId: ws, name: "Default", agentIds: [wag], isDefault: true, position: 0 });
	const ctr = await add(container, { workspaceId: ws, slug: "bulk-select", title: "Bulk select", instructions: "Add bulk select.", status: "draft" });
	// The member's own chat of the project: its summary is theirs alone to share (everyone else: 404).
	const ch = await add(chat, { workspaceId: ws, containerId: ctr, userId: member });
	ids["id@doc-edits"] = await add(docEdit, { workspaceId: ws, docId: "doc_none", chatId: ch, batchId: "turn_authz:doc_none", before: "a", after: "b" });
	ids["id@suggestions"] = "sug_00000000000000000000000000000000";
	ids["step@cleanup"] = "task";
	ids["id@installations"] = await add(githubInstallation, { orgId, installationId: 7, accountLogin: "northport" });
	await db.insert(fileConflict).values({ id: "cfl_0000000000000000000000000a", workspaceId: ws, container: null, path: "canvas/plan.md", kind: "text", source: "save", ours: { kind: "disk", name: "A change on disk" }, theirs: { kind: "person", name: "Member" } });
	ids["id@notifications"] = await add(notification, { userId: member, workspaceId: ws, kind: "done", title: "Done", body: "", href: "/" });
	const runner = (await (await owner.post(`/v1/orgs/${orgId}/runners`, { name: "northport-01" })).json()) as { runner: { id: string } };
	const personal = (await (await people.member.post("/v1/me/runners", { name: "member-pc" })).json()) as { runner: { id: string } };
	const invite = (await (await owner.post(`/v1/orgs/${orgId}/invites`, { role: "member" })).json()) as { invite: { id: string }; url: string };
	const account = (await (await people.member.post("/v1/agent-accounts", { provider: "codex" })).json()) as { id: string };
	const key = (await (await people.member.post("/v1/me/api-keys", { name: "laptop", scopes: ["read"] })).json()) as { key: { id: string } };
	const thread = await add(commentThread, { workspaceId: ws, anchor: { kind: "block", blockId: "blk_note" }, createdBy: owner.id });
	// A channel of the member alone: everyone else is told it does not exist.
	const cnv = await add(conversation, { orgId, workspaceId: ws, kind: "channel", name: "member-only", createdBy: member });
	await db.insert(conversationMember).values({ conversationId: cnv, userId: member });
	const cvm = await add(conversationMessage, { conversationId: cnv, seq: 1, userId: member, body: "First" });
	// The member's agent's proposal in that channel, and the member's approval rule on the project.
	ids["id@agent-proposals"] = await add(agentProposal, { workspaceId: ws, messageId: cvm, kind: "project", askedBy: member, payload: { title: "History", description: "x", repos: [], context: [], reviewers: [], agent: "Claude" } });
	ids["id@approval-rules"] = await add(approvalRule, { containerId: ctr, ownerId: member, forUserId: owner.id, scope: "project" });
	const cyc = await add(cycle, { workspaceId: ws, name: "Cycle 1", startsOn: "2026-01-05", endsOn: "2026-01-30", createdBy: owner.id });
	ids["id@cycle-goals"] = await add(cycleGoal, { cycleId: cyc, area: "Frontend", title: "Ship it", position: 0 });
	const ent = await createEntity(db, { orgId, workspaceId: ws, kind: "doc", components: { Title: { text: "Entity" }, Tags: { tags: ["a"] } }, by: owner.id, createdBy: owner.id });
	const tsk = await add(task, { workspaceId: ws, number: 1, title: "First task", position: 0, createdBy: owner.id });
	// The member's private calendar entry: everyone else is told it does not exist.
	ids["id@calendar-entries"] = await add(calendarEntry, { workspaceId: ws, ownerId: member, title: "Dentist", startsAt: new Date("2026-12-16T09:00:00Z"), endsAt: new Date("2026-12-16T10:00:00Z") });
	ids["id@links"] = await add(entityLink, { workspaceId: ws, fromKey: "doc:doc_a", fromKind: "doc", toKey: "file:uploads/a.pdf", toKind: "file", relation: "attached", originKey: "doc:doc_a", createdBy: owner.id });
	ids["id@comments"] = await add(comment, { threadId: thread, userId: owner.id, body: "First" });
	ids["id@sheets"] = await add(canvasSheet, { workspaceId: ws, name: "Creative", kind: "tab", createdBy: owner.id });
	const menv = await add(monitorEnvironment, { orgId, workspaceId: ws, name: "production", isDefault: true });
	await db.insert(monitorEnvVar).values({ environmentId: menv, name: "HOST", value: "https://api.northport.dev" });
	const flw = await add(flow, { orgId, workspaceId: ws, name: "API health", steps: [FlowStep.parse({ id: "s1", name: "Health", method: "GET", url: "https://api.northport.dev/health" })], webhookToken: "hook-token-0000000000000000", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE });
	ids["id@runs"] = await add(flowRun, { flowId: flw, workspaceId: ws, status: "passed", triggeredBy: "manual" });
	const cmon = await add(cronMonitor, { orgId, workspaceId: ws, name: "Nightly backup", pingToken: "ping-token-000000000000000", schedule: "0 3 * * *", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE });
	ids["id@monitors-sources"] = await add(monitorSource, { workspaceId: ws, monitorKind: "flow", monitorId: flw, repoId: rp, path: "src/routes/health.ts" });
	for (const kind of ["flows", "cron", "environments"]) (ROUTES[`POST /v1/monitors/${kind}/{id}/sources`]!.body as { repoId: string }).repoId = rp;
	const isrc = await add(insightSource, { orgId, workspaceId: ws, name: "Shop", display: "db.northport.dev:5432/shop", sslMode: "require", tableStructure: [{ schema: "public", name: "orders", visible: true, columns: [{ name: "total", type: "integer", nullable: false, visible: true }] }] });
	const ibrd = await add(insightBoard, { orgId, workspaceId: ws, sourceId: isrc, name: "Sales" });
	ids["id@cards"] = await add(insightCard, { boardId: ibrd, question: "Orders?", title: "Orders", sql: "select count(*) as value from orders", viz: "stat" });
	ROUTES["POST /v1/workspaces/{ws}/insights/boards"]!.body = { name: "Sales", sourceId: isrc };
	ROUTES["POST /v1/workspaces/{ws}/stats"]!.body = { blockId: "blk_stat", sourceId: isrc, question: "How many orders today?" };
	ids["id@alert-channels"] = await add(monitorAlertChannel, { orgId, workspaceId: ws, kind: "email", name: "On call", target: "oncall@northport.dev" });
	const stp = await t.deps.status.createPage({ id: ws, orgId }, { title: "Northport", published: true }, owner.id);
	const stc = await t.deps.status.createComponent(stp, { name: "API", flowIds: [flw], cronIds: [cmon] });
	const inc = await t.deps.status.createIncident(stp, { title: "API errors", body: "We see errors." }, owner.id);
	const mnt = await t.deps.status.createMaintenance(stp, { title: "Upgrade", startsAt: "2030-01-01T00:00:00Z", endsAt: "2030-01-01T01:00:00Z" }, owner.id);
	ids["id@feedback-entries"] = await add(feedbackEntry, { orgId, workspaceId: ws, source: "api", kind: "feature", title: "Bulk download", body: "" });
	await db.insert(feedbackForm).values({ orgId, workspaceId: ws, slug: "asset-library-feedback", title: "Asset library feedback", published: true });
	ids["id@status-subscribers"] = await add(statusSubscriber, { pageId: stp.id, email: "reader@example.com", unsubscribeTokenHash: "hash-of-a-token" });
	const iev = await add(incidentEvidence, { incidentId: inc.id, contentHash: "x", items: [] });
	ids["id@incident-drafts"] = await add(incidentDraft, { incidentId: inc.id, evidenceId: iev, kind: "postmortem", status: "ready", draft: { observations: [], hypotheses: [], summary: "API errors for ten minutes." } });

	const act = await add(action, { orgId, workspaceId: ws, slug: "vectorize-menu", kind: "action", title: "Vectorize menu", toolName: "vectorize_menu", liveAt: new Date() });
	const manifest = { kind: "action" as const, title: "Vectorize menu", description: "", inputs: [], steps: [{ id: "run", name: "Run", kind: "script" as const, run: "run.sh", tools: [], reads: [], writes: [], secrets: [], optional: false, approvers: [], timeoutMs: 60_000 }], outputs: [], triggers: [], repos: [] };
	const acv = await add(actionVersion, { workspaceId: ws, actionId: act, number: 1, status: "applied", branch: "main", commitSha: "abc1234", manifest });
	ids["id@action-versions"] = await add(actionVersion, { workspaceId: ws, actionId: act, status: "proposed", branch: "edit/x", commitSha: "def5678", manifest });
	await db.update(action).set({ currentVersionId: acv });
	ids["id@action-runs"] = await add(actionRun, { workspaceId: ws, actionId: act, versionId: acv, number: 1, status: "failed", triggeredBy: "manual", inputs: {} });
	ids["id@action-secrets"] = await add(actionSecret, { orgId, workspaceId: ws, name: "STEAM_USER", scope: "workspace" });
	ids["id@secret-names"] = await add(secretName, { id: "snm_authzfixture", orgId, name: "AUTHZ_NAMED", sealedScope: "org", sealedOwner: orgId, sealedName: "secret:snm_authzfixture" });
	ids["id@action-toolbox-tools"] = await add(actionTool, { workspaceId: ws, name: "godot", installScript: "actions/.toolbox/godot.sh" });
	ids["id@action-toolbox-folders"] = await add(actionFolder, { workspaceId: ws, path: "files/menus/" });

	Object.assign(ids, {
		"id@actions": act,
		org: orgId,
		ws,
		"project@v1-projects": ws,
		userId: spare.id,
		token: invite.url.split("/invite/")[1]!,
		sha: "abc1234",
		item: "que_none",
		messageId: "msg_none",
		index: "0",
		subagentId: "toolu_none",
		processId: "evc_none:4242",
		runId: "run_none",
		run: "rrn_none",
		block: "blk_none",
		attachmentId: "catt_none",
		linkId: "crp_none",
		"slug@workspaces": "asset-library",
		"slug@by-slug": "bulk-select",
		"id@containers": ctr,
		containerId: ctr,
		"id@conflicts": "cfl_0000000000000000000000000a",
		"id@chats": ch,
		batch: "turn_authz:doc_none",
		"id@workspace-agents": wag,
		"child@second-opinions": "cht_nope",
		"id@agent-accounts": account.id,
		"id@api-keys": key.key.id,
		"id@users": spare.id,
		version: "1",
		"id@buckets": "bkt_none",
		label: "web-none0000",
		"id@comment-threads": thread,
		"id@conversations": cnv,
		"id@conversation-messages": cvm,
		"id@cycles": cyc,
		"id@tasks": tsk,
		key: `task:${tsk}`,
		number: "1",
		"id@environments": menv,
		"name@vars": "HOST",
		"id@flows": flw,
		"id@cron": cmon,
		"id@sources": isrc,
		entity: ent.id,
		type: "Tags",
		"id@insights-boards": ibrd,
		user: spare.id,
		"id@feedback": "fbk_none",
		"slug@feedback-forms": "asset-library-feedback",
		code: "ABCD-EFGH",
		repo: "atlas",
		name: "web",
		var: "LOG_LEVEL",
		port: "5173",
		domain: "more.northport.dev",
		provider: "mistral",
		"id@passkeys": "pky_not_a_real_one",
		"id@runners": runner.runner.id,
		"runner@grants": runner.runner.id,
		"id@me-runners": personal.runner.id,
		"id@runner-promotions": "rpr_none",
		"id@invites": invite.invite.id,
		"id@repos": rp,
		"id@github-connections": "ghc_none",
		rid: "rar_none",
		"id@terminals": "trm_none",
		"id@uploads": "upl_none",
		"id@status-pages": stp.id,
		"slug@status": stp.slug,
		"id@status-components": stc.id,
		"id@incidents": inc.id,
		"id@maintenance": mnt.id,
		doc: "doc_shared01",
		"stage@stages": "1",
		// A runner id the workspace does not allow: a call past the gate finds nothing (404).
		"runner@runners": "rnr_nope",
		"mod@mods": "authz",
		"key@kv": "ui.filters",
		"key@instance-settings": "AUTOMATIONS_ENGINE",
		"name@secrets": "AUTHZ_KEY",
		"hook@webhooks": "hk_authz_missing",
		"event@events": "1",
		"system@systems": "inbound",
		"provider@oauth": "github",
		"action@mod-actions": "checklist.open",
		"feature@features": "preview",
	});
	const gl = await add(goal, { workspaceId: ws, slug: "build-my-own-discord", title: "Build my own Discord", statement: "Build my own Discord" });
	ids["id@goals"] = gl;
	ids.env = await add(appEnvironment, { orgId, workspaceId: ws, name: "Staging", slug: "staging" });
	ids["project@projects"] = await add(container, { workspaceId: ws, slug: "goal-card", title: "A card", instructions: "The plan", status: "draft", agentState: "idle", unstarted: true, goalId: gl, goalPosition: 0 });
	// A workspace's own mod with one version, and a draft of it, for the mods routes.
	const authzMod = { "mod.json": JSON.stringify({ id: "authz", name: "Authz", version: "1.0.0", rules: "rules.md" }), "rules.md": "Be brief." };
	await db.insert(modSource).values({ orgId, modId: "authz", home: "workspace", homeId: ws, files: authzMod, rev: 1 });
	await db.insert(modRevision).values({ orgId, modId: "authz", rev: 1, files: authzMod, message: "First" });
	ids["draft@drafts"] = await add(modDraft, { orgId, modId: "authz", workspaceId: ws, summary: "Shorter rules", baseRev: 1, changes: { "rules.md": "Be very brief." } });
	ids["id@investigations"] = await add(canvasSheet, { workspaceId: ws, name: "Why are thumbnails regenerated", kind: "investigation", question: "Why are thumbnails regenerated on every deploy?", state: "finished" });
	// Plan W: the member's own view, pin and folder; an org-wide inbox thread filed in the project with one offer; a source and a rule.
	ids["id@views"] = await add(savedView, { orgId, ownerKind: "user", userId: member, app: "items", name: "Mine", query: { q: "", group: null, sort: null, dir: "desc", columns: [], boardColumns: [] }, createdBy: member });
	ids["id@pins"] = await add(pin, { orgId, userId: member, entityKey: "item:itm_pinned", label: "Pinned" });
	ROUTES["POST /v1/pins/reorder"]!.body = { orgId, ids: [] };
	ids["id@inbox-folders"] = await add(inboxFolder, { orgId, userId: member, name: "Mine" });
	ids.thread = await add(inboxThread, { orgId, projectId: ws, source: "agent", subject: "May I merge?", audience: "org", offers: [{ id: "ofr_authz", kind: "open", label: "Open" }] });
	ids.offer = "ofr_authz";
	ROUTES["POST /v1/inbox/bulk"]!.body = { threadIds: [ids.thread], action: "read" };
	ids["id@inbox-sources"] = await add(inboxSource, { orgId, kind: "mail", name: "Sales", address: "sales@mail.northport.dev", createdBy: owner.id });
	ids["id@inbox-rules"] = await add(inboxRule, { orgId, name: "Clients", match: { senderDomain: "client.example" }, actions: { label: "client" }, createdBy: owner.id });
	ROUTES["POST /v1/inbox/rules/test"]!.body = { orgId, sample: { from: "a@client.example" } };
	ROUTES["POST /v1/inbox/rules/preview"]!.body = { orgId };
	ids["id@ask"] = await add(conversation, { orgId, workspaceId: ws, kind: "channel", name: "ask", createdBy: member });
	await db.insert(conversationMember).values({ conversationId: ids["id@ask"], userId: member });
	ROUTES["POST /v1/conversations/{id}/agents"]!.body = { agentAccountId: account.id };
	ids.account = account.id;
	ids["id@items"] = await add(item, { orgId, projectId: ws, number: 900, title: "Authz item" });
	ids.ref = ids["id@items"];
	ids["id@labels"] = await add(label, { orgId, projectId: ws, name: "Authz fixture", createdBy: owner.id });
	(ROUTES["POST /v1/orgs/{org}/labels"]!.body as { projectId: string }).projectId = ws;
	const other = await add(item, { orgId, projectId: ws, number: 901, title: "Authz other item" });
	const waiting = await add(item, { orgId, projectId: ws, number: 902, title: "Authz waiting item" });
	ROUTES["POST /v1/items/{id}/relations"]!.body = { to: other, kind: "relates" };
	ids["id@relations"] = await add(itemRelation, { orgId, fromItemId: waiting, toItemId: other, kind: "blocks" });
	ids["id@queue"] = await add(itemQueue, { orgId, projectId: ws, itemId: waiting, requestedBy: owner.id });
	ROUTES["POST /v1/projects/{project}/queue/reorder"]!.body = { ids: [ids["id@queue"]] };
	ids["id@v1-runs"] = await add(run, { orgId, projectId: ws, number: 1, kind: "test", sourceTable: "test_run", sourceId: "authz", title: "Authz run", status: "succeeded" });
	ROUTES["POST /v1/items/{id}/move-project"]!.body = { projectId: ws };
	ids["id@objects"] = await add(object, { orgId, projectId: ws, kind: "prototype", refId: ".yard/prototypes/authz.yproto", path: ".yard/prototypes/authz.yproto", title: "Authz" });
	ids["id@photos"] = await add(photo, { orgId, projectId: ws, path: "photos/site-1.jpg", sha256: "0".repeat(64) });
	const hostedObj = await add(object, { orgId, projectId: ws, kind: "app", refId: ".yard/apps/authz-app.app", path: ".yard/apps/authz-app.app", title: "Authz app" });
	await db.insert(hostedApp).values({ objectId: hostedObj, orgId, projectId: ws, subdomain: "authz-app", runsOn: runner.runner.id, status: "stopped" });
	ids["id@apps"] = hostedObj;
	ids["commit@history"] = "abc1234";
	ids["sub@subdomains"] = "authz-free";
	for (const key of ["POST /v1/projects/{project}/apps", "POST /v1/apps/{id}/deploy"]) (ROUTES[key]!.body as { runsOn: string }).runsOn = runner.runner.id;
	ROUTES["GET /v1/hosting/subdomains/{sub}/available"]!.query = `org=${orgId}`;
	ids["id@albums"] = await add(object, { orgId, projectId: ws, kind: "album", refId: ".yard/photos/albums/site.yalbum", path: ".yard/photos/albums/site.yalbum", title: "Site" });
	ids["id@research"] = await add(research, { orgId, homeProjectId: ws, docId: "doc_research01", title: "Shadow maps", layer: "topic", category: "Rendering/Shadows" });
	ids["id@research-examples"] = await add(researchExample, { orgId, researchId: ids["id@research"], projectId: ws, kind: "scene", title: "Cascades", path: ".yard/research/examples/cascades.yexample", status: "ready" });
	const atm = await add(object, { orgId, projectId: ws, kind: "automation", refId: "act_authzfixture", title: "Authz automation" });
	const atmSpec = FlowBundle.parse({ schema: "yard/flow@1", name: "authz", title: "Authz automation", kind: "workflow", triggers: [{ type: "manual" }], steps: [{ id: "run", name: "Run", type: "script", run: "run.sh" }] });
	await db.insert(automation).values({ objectId: atm, orgId, projectId: ws, slug: "authz", kind: "workflow", trigger: atmSpec.triggers, spec: atmSpec, path: ".yard/automations/authz.flow" });
	ids["id@automations"] = atm;
	ids["run@automation-runs"] = await add(automationRun, { objectId: atm, projectId: ws, status: "waiting", waitingFor: "an approval" });
	ids["token@automations"] = "whk_authzfixturenotarealtoken0000";
	// A remote run's standing answer nobody gave: allowed actors get 404 grant_not_found past the gate.
	ids["grant@grants"] = "rrd_authzfixture";
	ids["id@vault-logins"] = await add(loginVaultEntry, { orgId, domain: "app.example.com", label: "Authz fixture", sealedName: "login:lgn_authzfixture" });
	ids["id@project-templates"] = await add(projectTemplate, { orgId, slug: "authz-fixture", name: "Authz fixture", parts: ["items"] });
	const itg = await add(object, { orgId, projectId: ws, kind: "integration", refId: ".yard/integrations/authz-fixture", path: ".yard/integrations/authz-fixture", title: "Authz fixture" });
	await db.insert(integration).values({ objectId: itg, orgId, projectId: ws, name: "authz-fixture", title: "Authz fixture", version: 1, prompt: "Read the orders.", createdBy: owner.id });
	ids["id@built-integrations"] = itg;
	(ROUTES["POST /v1/orgs/{org}/built-integrations"]!.body as { project: string }).project = ws;
	(ROUTES["PATCH /v1/runners/{id}/storage"]!.body as { org: string }).org = ids.org!;
	(ROUTES["PUT /v1/runners/{id}/keep"]!.body as { org: string }).org = ids.org!;
	(ROUTES["POST /v1/runners/{id}/wake"]!.body as { org: string }).org = ids.org!;
	for (const key of ["PUT /v1/projects/{project}/files/keep", "POST /v1/projects/{project}/files/reveal"]) (ROUTES[key]!.body as { machineId: string }).machineId = ids["id@me-runners"]!;
	// Some sixty rows and calls: a few seconds, more when every core runs a test file.
}, 30_000);
afterAll(() => t.close());

/** Fills `{param}` placeholders; `{id}` and `{slug}` mean different things under different parents. */
function fill(path: string): string {
	const parts = path.split("/");
	return parts
		.map((part, i) => {
			const name = part.match(/^\{(\w+)\}$/)?.[1];
			if (!name) return part;
			// `/v1/me/runners/{id}` is a personal runner, not an organization's.
			const value = (parts[2] === "me" ? ids[`${name}@me-${parts[i - 1]}`] : undefined) ?? ids[`${name}@${parts[i - 2]}-${parts[i - 1]}`] ?? ids[`${name}@${parts[i - 1]}`] ?? ids[name];
			if (!value) throw new Error(`no value for {${name}} in ${path}`);
			return value;
		})
		.join("/");
}

async function call(key: string, route: Route, actor: Actor): Promise<{ status: number; code: string }> {
	const [method, path] = key.split(" ") as [string, string];
	const hasBody = method !== "GET" && method !== "DELETE";
	const res = await t.request(`${fill(path)}${route.query ? `?${route.query}` : ""}`, {
		method,
		cookie: actor === "anon" ? undefined : people[actor].cookie,
		...(hasBody ? { json: route.body ?? {} } : {}),
	});
	const code = res.headers.get("content-type")?.includes("json") ? (((await res.json()) as { code?: string }).code ?? "") : "";
	return { status: res.status, code };
}

const refused = (o: Outcome): o is 401 | 403 | 404 => o !== "ok";

describe("authorization matrix", () => {
	test("every documented operation has a policy, and every policy names a real operation", async () => {
		const doc = (await (await t.request("/v1/openapi.json")).json()) as { paths: Record<string, Record<string, unknown>> };
		const documented = Object.entries(doc.paths).flatMap(([path, item]) => Object.keys(item).map((method) => `${method.toUpperCase()} ${path}`));
		const unlisted = documented.filter((key) => !ROUTES[key]);
		expect(unlisted).toEqual([]);
		const stale = Object.keys(ROUTES).filter((key) => !documented.includes(key) && !key.endsWith("/file") && !key.endsWith("/content") && !key.endsWith("/{file}"));
		expect(stale).toEqual([]);
		expect(SELF_AUTHENTICATING).toHaveLength(6);
	});

	test("people who must be refused are refused, with the status that gives nothing away", async () => {
		const wrong: string[] = [];
		for (const [key, route] of Object.entries(ROUTES)) {
			if (route.policy === "public") continue;
			for (const actor of ["anon", "outsider", "viewer", "member", "admin"] as Actor[]) {
				const expected = EXPECT[route.policy][actor];
				if (!refused(expected)) continue;
				const got = await call(key, route, actor);
				if (got.status !== expected) wrong.push(`${key} as ${actor}: expected ${expected}, got ${got.status} ${got.code}`);
				// A refusal by 404 must look exactly like "no such thing".
				else if (expected === 404 && !HIDDEN.has(got.code)) wrong.push(`${key} as ${actor}: 404 with revealing code "${got.code}"`);
			}
		}
		expect(wrong).toEqual([]);
	}, 120_000);

	test("people who are allowed get past the gate", async () => {
		const wrong: string[] = [];
		for (const [key, route] of Object.entries(ROUTES)) {
			if (route.policy === "public" || route.skipAllowed) continue;
			for (const actor of ["outsider", "viewer", "member", "admin"] as Actor[]) {
				if (EXPECT[route.policy][actor] !== "ok") continue;
				const got = await call(key, route, actor);
				const blocked = got.status === 401 || got.status === 403 || (got.status === 404 && ["org_not_found", "workspace_not_found", "chat_not_found", "container_not_found", "agent_account_not_found"].includes(got.code));
				// 400 means the sample request in the table is wrong, which would hide a real answer.
				if (blocked || got.status === 400 || got.status >= 500) wrong.push(`${key} as ${actor}: ${got.status} ${got.code}`);
			}
		}
		expect(wrong).toEqual([]);
	}, 120_000);

	test("marking someone else's notification as read changes nothing", async () => {
		// The calls above may have notified the member (a reply in a comment thread they are in).
		await people.member.post("/v1/notifications/read-all");
		const [fresh] = await t.deps.db.insert(notification).values({ userId: people.member.id, kind: "done", title: "Fresh", body: "", href: "/" }).returning();
		expect((await people.admin.post(`/v1/notifications/${fresh!.id}/read`)).status).toBe(200);
		const mine = (await (await people.member.get("/v1/notifications")).json()) as { unread: number };
		expect(mine.unread).toBe(1);
	});

	test("a request from another origin is refused before anything else", async () => {
		const res = await t.request(`/v1/orgs/${ids.org}`, { method: "PATCH", cookie: people.admin.cookie, origin: "https://evil.example", json: { name: "Owned" } });
		expect(res.status).toBe(403);
	});
});

/**
 * Spec D5: a switchable feature turned off in Settings › Features answers 404 on every route of it, whoever calls; on
 * again, the same calls get what they got before. Which routes are whose is `FEATURE_DEFS[…].routes`; the sample
 * requests are the ones above.
 */
describe("a feature that is off", () => {
	const routesOf = (feature: FeatureKey) =>
		Object.entries(ROUTES).filter(([key]) => {
			const [method, path] = key.split(" ") as [string, string];
			return featureOfApiRoute(method, path) === feature;
		});
	const callerOf = (route: Route): Actor | null => {
		if (route.policy === "public") return "anon";
		const ok = (["admin", "member", "viewer", "outsider"] as Actor[]).find((a) => EXPECT[route.policy as Exclude<Policy, "public">][a] === "ok");
		return ok ?? null;
	};
	const turn = async (feature: FeatureKey, enabled: boolean) => {
		const res = await people.admin.put(`/v1/orgs/${ids.org}/features/${feature}`, { enabled });
		expect(res.status).toBe(200);
	};

	test("every feature with routes has some in the table", () => {
		for (const feature of ["calendar", "insights", "feedback"] as const) expect(FEATURE_DEFS[feature].routes.length).toBeGreaterThan(0);
		for (const feature of FEATURES) if (FEATURE_DEFS[feature].routes.length) expect(routesOf(feature).length).toBeGreaterThan(0);
	});

	for (const feature of FEATURES) {
		test(`${feature}: off answers 404 on each of its routes, on brings them back`, async () => {
			const routes = routesOf(feature);
			await turn(feature, false);
			const wrong: string[] = [];
			const off = new Map<string, string>();
			try {
				for (const [key, route] of routes) {
					const actor = callerOf(route);
					if (!actor) continue;
					const got = await call(key, route, actor);
					if (got.status !== 404 || got.code !== "feature_off") off.set(key, `${key} as ${actor} while off: ${got.status} ${got.code}`);
				}
			} finally {
				await turn(feature, true);
			}
			for (const [key, route] of routes) {
				const actor = callerOf(route);
				if (!actor) continue;
				const got = await call(key, route, actor);
				if (got.code === "feature_off") wrong.push(`${key} as ${actor} while on: ${got.status} ${got.code}`);
				// A sample row the matrix above already deleted is not found either way: there is nothing to hide.
				const missing = got.status === 404 && /_not_found$/.test(got.code);
				if (off.has(key) && !missing) wrong.push(off.get(key)!);
			}
			expect(wrong).toEqual([]);
		}, 60_000);
	}
});
