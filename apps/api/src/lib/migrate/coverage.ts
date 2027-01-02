/**
 * The lossless audit's map (plan D, "Lossless audit" in `.yard/sources/plan/subplans/D-data-migration.md`): where
 * every table an install had before the model change (the 147 tables at migration `0146`) and every file of a project
 * home goes in the new model. `lossless.test.ts` holds it to the database: every table of 0146 is named here, none
 * is named that is not, and every column of every row is still there after the upgrade, with the same value, except
 * the rewrites listed in `REWRITES`.
 *
 * How a table is carried:
 *
 *   kept      stays where it is, same name, same columns (new columns may be added); the new API reads it.
 *   renamed   the same rows under the new name (`TABLE_RENAMES`), by a drizzle migration (0147).
 *   copied    stays where it is, and a data job (`job`) copies it into the new model (`to`); the old rows are only
 *             read, so the copy can be done again or rolled back. Removing them is the cleanup's (DM44), with a person.
 *   archived  dead or left over (a removed feature): stays where it is, and `legacy-archive` copies each row into
 *             `legacy_archive` and a JSON export in the project home. Nothing reads it any more.
 *   derived   computed from other rows (an index, a cache, counters): kept, and rebuilt from its sources.
 *   ephemeral short-lived by design (codes, leases, queues of minutes): kept as it is; it expires as before.
 */

export type How = "kept" | "renamed" | "copied" | "archived" | "derived" | "ephemeral";

export interface Coverage {
	how: How;
	/** The new home: a table, or tables, or a bundle path. */
	to: string;
	/** The data job that carries it (a name in `registry.ts` JOBS). */
	job?: string;
	note?: string;
}

/** Old table → new table, renamed in place by 0147 (same rows, same ids). */
export const TABLE_RENAMES: Record<string, string> = {
	workspace: "project",
	workspace_member: "project_member",
	workspace_repo: "project_repo",
	runner: "machine",
	agent_account_workspace: "agent_account_project",
	container_attachment: "item_attachment",
	container_check: "item_check",
	container_criterion: "item_criterion",
	container_repo: "item_repo",
};

const kept = (to: string, note?: string): Coverage => ({ how: "kept", to, ...(note ? { note } : {}) });
const copied = (job: string, to: string, note?: string): Coverage => ({ how: "copied", job, to, ...(note ? { note } : {}) });
const archived = (note: string): Coverage => ({ how: "archived", to: "legacy_archive", job: "legacy-archive", note });
const derived = (note: string): Coverage => ({ how: "derived", to: "itself", note });
const ephemeral = (note: string): Coverage => ({ how: "ephemeral", to: "itself", note });
const renamed = (from: string, extra: Partial<Coverage> = {}): Coverage => ({ how: "renamed", to: TABLE_RENAMES[from]!, ...extra });

export const COVERAGE: Record<string, Coverage> = {
	// Identity, org, access: unchanged.
	user: copied("o-notification-prefs", "user + notification_pref", "the email_* switches also become notification_pref email rows; the columns stay"),
	passkey: kept("passkey"),
	session: kept("session", "an old cookie still signs in (id = sha256 of the token)"),
	email_verification: ephemeral("a code of minutes"),
	auth_attempt: ephemeral("sliding-window rate limit"),
	org: copied("o-org-plan", "org + org_plan", "slug and id kept: every /[org]/ URL resolves"),
	org_member: kept("org_member"),
	org_invite: kept("org_invite", "a workspace grant reads as the project"),
	api_key: kept("api_key", "yard_ keys keep working"),
	cli_login: ephemeral("device-code flow of minutes"),
	user_preference: kept("user_preference"),
	setting: kept("setting"),
	admin_claim: kept("admin_claim"),
	audit_event: kept("audit_event"),
	email_event: kept("email_event"),

	// Workspace → project.
	workspace: renamed("workspace", { job: "project-key", note: "gets key (project-key), colour and item_seq (0148); id, slug and folder kept; /v1/workspaces/{id} still answers" }),
	workspace_member: renamed("workspace_member"),
	workspace_repo: renamed("workspace_repo", { job: "o-main-repo", note: "mode from read_only (0155), a main repo picked" }),
	workspace_runner: kept("workspace_runner", "a project's other machines"),
	workspace_agent: copied("agents-named", "agent (is_crew)", "the crew member stays; its provider and model become a named agent"),
	monitor_settings: kept("monitor_settings"),

	// Docs and comments.
	canvas_sheet: { how: "copied", job: "item-merge", to: "item (investigations) / legacy_archive (kind canvas)", note: "investigations become items; tabs stay docs; dead canvases are archived" },
	doc_pending: kept("doc_pending", "unflushed Yjs updates, applied when the runner is back, as before"),
	doc_edit: kept("doc_edit"),
	doc_share: copied("doc-continuity", "doc_share", "token kept: public links resolve; doc ids re-pointed after layout v2, old values marked"),
	comment_thread: copied("comment-objects", "comment_thread.object_id", "anchor kept; unreadable anchors copied to legacy_archive"),
	comment: kept("comment"),
	file_conflict: kept("file_conflict"),

	// Containers and tasks → items.
	container: copied("item-merge", "item", "one item per task and its container (the task's number), lone ones numbered from item_seq, deleted ones in the trash; ctr_ ids and slugs resolve through item.container_id; unreadable plan/progress/links/needs/review copied to legacy_archive"),
	task: copied("item-merge", "item", "T-n → KEY-n (same number); tsk_ ids resolve through item.task_id"),
	goal: { how: "copied", job: "item-merge", to: "item (kind goal) / legacy_archive", note: "goals become goal items; ones left over are archived" },
	cycle: kept("cycle"),
	cycle_goal: { how: "copied", job: "item-merge", to: "item.cycle_goal_id / legacy_archive", note: "pointed at by items; the others archived" },
	container_repo: renamed("container_repo", { job: "w-relations", note: "follows_id → item_relation (follows); branches kept" }),
	container_attachment: renamed("container_attachment"),
	container_check: renamed("container_check"),
	container_criterion: renamed("container_criterion"),
	criterion_block: kept("criterion_block"),
	merge_queue_item: kept("merge_queue_item", "item id filled by the dual-write"),
	crew_rule: kept("crew_rule", "agent_ids read through normalizeCrew; unreadable values copied to legacy_archive"),
	crew_rule_override: kept("crew_rule_override"),
	approval_rule: kept("approval_rule"),
	chat_summary: kept("chat_summary"),
	chat: kept("chat", "conversation_id follows a merged DM"),
	chat_message: kept("chat_message", "meta read through normalizeChatMeta; unreadable values copied to legacy_archive"),
	chat_queue: copied("w-item-queue", "chat_queue + item_queue", "turns waiting keep waiting"),
	agent_proposal: kept("agent_proposal"),
	box_oom_kill: kept("box_oom_kill"),
	review_digest: archived("removed feature"),
	review_read: archived("removed feature"),

	// Messages.
	conversation: copied("dm-merge", "conversation (org DMs)", "one pair's DMs from several workspaces merge into the oldest; the others archived with an alias"),
	conversation_member: copied("dm-merge", "conversation_member", "read marks carried to the new numbering; the old rows stay"),
	conversation_message: copied("dm-merge", "conversation_message", "same rows and ids, moved to the merged DM and numbered again; the old DM and number kept in legacy_archive (conversation_message.origin)"),
	conversation_reaction: kept("conversation_reaction", "goes with its message"),

	// Plan, calendar, inbox, links, search, entities.
	calendar_entry: kept("calendar_entry", "the calendar was removed; its rows are kept until a cleanup is approved"),
	notification: copied("w-inbox", "inbox_thread + inbox_entry", "read and settled kept"),
	subscription: kept("subscription", "org_id added (0153)"),
	entity: kept("entity", "the mod kinds' store"),
	component: kept("component"),
	component_type: kept("component_type"),
	entity_link: copied("object-backfill", "object_link", "lnk_ id kept; container and task ends read as their items"),
	entity_activity: kept("entity_activity"),
	search_document: derived("the search index, rebuilt from its sources; tsv is generated"),
	event_outbox: ephemeral("delivery queue to mods; delivered rows age out"),
	bus_payload: ephemeral("cluster bus payloads of seconds"),

	// Repos, GitHub, machines, storage, secrets.
	repo: kept("repo"),
	github_identity: copied("o-github-default", "github_identity + github_connection (default)"),
	github_installation: kept("github_installation"),
	runner: renamed("runner", { note: "machine: rnr_ id and scope kept" }),
	runner_connect: ephemeral("device-code flow"),
	runner_connection: ephemeral("which API process holds a runner's socket"),
	runner_device_change: kept("runner_device_change"),
	runner_need_check: kept("runner_need_check"),
	runner_promotion: kept("runner_promotion"),
	remote_run: copied("w-runs-backfill", "run (last 90 days)"),
	direct_ticket: ephemeral("a one-time ticket of minutes"),
	api_instance: ephemeral("API process heartbeats"),
	storage_bucket: kept("storage_bucket"),
	storage_migration: kept("storage_migration"),
	org_storage: { how: "archived", to: "storage_bucket / legacy_archive", job: "legacy-archive", note: "a setting not carried over is reported (no key copied)" },
	secret: copied("secret-names", "secret + secret_name", "sealed values never read or rewritten"),
	sealed_secret: copied("secret-names", "sealed_secret + secret_name", "sealed values never read or rewritten"),
	org_vault: kept("org_vault", "never rewritten"),
	vault_grant: kept("vault_grant", "never rewritten"),
	agent_account: copied("agents-named", "agent_account.agent_id + agent_default", "credential rows (agent:<id>) untouched"),
	agent_account_workspace: renamed("agent_account_workspace"),
	agent_usage: copied("w-runs-backfill", "run (last 90 days)", "the usage rows stay for billing and limits"),
	agent_usage_limit: kept("agent_usage_limit"),
	agent_limit_snapshot: derived("the providers' last reported limits; refreshed by the next turn"),
	edge_usage: derived("monthly counters"),

	// Automations, monitors, insights, status.
	action: copied("flows-to-automations", "automation + .yard/automations/<slug>.flow", "keeps running until cut-over"),
	action_version: copied("flows-to-automations", "automation_version"),
	action_trigger: copied("flows-to-automations", "automation flow triggers", "webhook tokens kept"),
	action_run: copied("w-runs-backfill", "run (last 90 days)"),
	action_step_result: kept("action_step_result", "read with its run"),
	action_secret: copied("secret-names", "action_secret + secret_name"),
	action_settings: kept("action_settings"),
	action_tool: kept("action_tool"),
	action_folder: kept("action_folder"),
	flow: copied("flows-to-automations", "automation (healthcheck)", "webhook_token kept"),
	flow_run: kept("flow_run"),
	flow_step_result: kept("flow_step_result"),
	cron_monitor: copied("flows-to-automations", "automation (ping trigger)", "ping URLs keep working"),
	cron_ping: kept("cron_ping"),
	cron_execution: kept("cron_execution"),
	monitor_environment: copied("secret-names", "monitor_environment + secret_name"),
	monitor_env_var: kept("monitor_env_var", "sealed values stay in secret"),
	monitor_alert: kept("monitor_alert"),
	monitor_alert_channel: kept("monitor_alert_channel"),
	monitor_source: kept("monitor_source"),
	insight_board: kept("insight_board", "the insights app reads it"),
	insight_card: kept("insight_card"),
	insight_snapshot: kept("insight_snapshot"),
	insight_source: kept("insight_source", "credentials sealed in secret"),
	status_page: kept("status_page", "public slugs kept"),
	status_component: kept("status_component"),
	status_subscriber: kept("status_subscriber"),
	status_notification: kept("status_notification"),
	incident: kept("incident"),
	incident_update: kept("incident_update"),
	incident_draft: kept("incident_draft"),
	incident_evidence: kept("incident_evidence"),
	incident_postmortem: kept("incident_postmortem"),
	maintenance_window: kept("maintenance_window"),

	// Hosting, tests, mods, feedback.
	app_config: copied("hosting-to-apps", "app + .yard/apps/<name>.app", "address kept: public labels and subdomains do not change"),
	app_env: kept("app_env", "sealed values stay in secret under their ids"),
	app_environment: kept("app_environment"),
	app_environment_source: kept("app_environment_source"),
	hosted_instance: kept("hosted_instance"),
	hosted_db_credential: kept("hosted_db_credential"),
	hosting_domain: kept("hosting_domain"),
	public_host: kept("public_host", "labels on *.yrd.sh unchanged"),
	published_port: kept("published_port"),
	test_config: kept("test_config"),
	test_run: copied("w-runs-backfill", "run (last 90 days)"),
	test_run_result: kept("test_run_result"),
	test_baseline: kept("test_baseline"),
	mod_install: copied("mods-rekey", "mod_install.item_id (+ folded_into, o-fold-mods)"),
	mod_kv: copied("mods-rekey", "mod_kv.item_id", "the folded mods' importers read it"),
	mod_source: kept("mod_source"),
	mod_revision: kept("mod_revision"),
	mod_draft: kept("mod_draft"),
	mod_approval: ephemeral("a one-time approval of minutes"),
	mod_webhook: kept("mod_webhook", "signing secrets untouched"),
	feedback: kept("feedback"),
	feedback_form: kept("feedback_form"),
	feedback_entry: kept("feedback_entry"),
};

/**
 * Columns of old rows a job may change, with why; every other old column keeps its value byte for byte. `*` is any
 * table.
 */
export const REWRITES: Record<string, Record<string, string>> = {
	"*": { updated_at: "moved by a job that fills a new column of the row (its $onUpdate)" },
	conversation_message: { conversation_id: "dm-merge: moved to the merged DM (the old one in legacy_archive)", seq: "dm-merge: numbered again in written order (the old one in legacy_archive)" },
	conversation: { archived_at: "dm-merge: a DM merged into another is archived, with an alias" },
	conversation_member: { last_read_seq: "dm-merge: the read mark in the merged DM's numbering (the last message read in any of them)" },
	chat: { conversation_id: "dm-merge: follows its DM" },
	agent_account: { is_active: "o-agent-default: where a person had no default for a provider, the oldest account becomes it" },
};

/** The files of a project home (inventory §2) and where layout v2 puts them (runner `migrate/steps/*`). */
export const FILE_COVERAGE: { path: string; to: string; step: string }[] = [
	{ path: "docs/<id8>-<slug>.md", to: ".yard/docs/<slug>.ydoc/index.md (+ assets/, .meta/meta.json)", step: "docs" },
	{ path: ".yard/docs.json", to: "kept (the index; its files are the bundles' pages)", step: "docs" },
	{ path: ".yard/docs/canvas.ybin, .yard/snapshot.json", to: ".yard/runtime/", step: "runtime" },
	{ path: ".yard/canvas/<blockId>.json, edges.json, settings.json", to: ".yard/canvas/main.ycanvas/", step: "canvas" },
	{ path: "canvas/<id>.md (notes)", to: "kept in place", step: "canvas" },
	{ path: "<slug>/ (spec.md, canvas/, .yard/progress.md, report.md, screenshots, sources, attachments, .git)", to: ".yard/items/<KEY-n>.item/", step: "items" },
	{ path: ".archived/<slug>/", to: ".yard/archive/items/<KEY-n>.item/", step: "items" },
	{ path: "<slug>/<repo>/, <repo>--f<part>/ (worktrees)", to: ".yard/worktrees/<KEY-n>--<repo> (+ a worktree pointer in the bundle)", step: "worktrees" },
	{ path: ".yard/conflicts/, .yard/action-runs/, .yard/action-state/, .yard/toolbox/, .yard/userhome/", to: ".yard/runtime/", step: "runtime" },
	{ path: ".yard/run/", to: "kept in place (tools in the box write there)", step: "runtime" },
	{ path: "prototypes/<slug>/", to: ".yard/prototypes/<slug>.yproto/ (a copy; the v1 folder stays)", step: "prototypes-to-yproto (API job)" },
	{ path: "(app_config rows)", to: ".yard/apps/<name>.app/app.yaml", step: "hosting-to-apps (API job)" },
	{ path: "actions/<slug>/", to: "kept; .yard/automations/<slug>.flow written beside", step: "flows-to-automations (API job)" },
	{ path: "(goal, cycle_goal, canvas_sheet canvas, review_* rows)", to: ".yard/archive/legacy/<group>.json", step: "legacy-archive (API job)" },
	{ path: "uploads/ (incl. uploads/messages/<conversation>/), files/, contexts/, sheets/, studio/, repos/, goals/, .yard/mods/", to: "kept in place", step: "none" },
	{ path: ".git (home history)", to: "kept; one commit records the move, so git follows the renames", step: "commit" },
];
