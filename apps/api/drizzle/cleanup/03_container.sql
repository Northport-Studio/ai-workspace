-- DM44 cleanup 3 of 5 (gated): the `container` table, merged into `item` (DM11). The foreign keys that still point at
-- it are dropped one by one (their columns and rows stay); `item`'s went with step 1 and `task`'s with step 2. No
-- CASCADE: a key added since makes the last statement fail, so this file is brought up to date instead.
ALTER TABLE IF EXISTS "action" DROP CONSTRAINT IF EXISTS "action_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "action_run" DROP CONSTRAINT IF EXISTS "action_run_caller_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "app_config" DROP CONSTRAINT IF EXISTS "app_config_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "app_env" DROP CONSTRAINT IF EXISTS "app_env_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "approval_rule" DROP CONSTRAINT IF EXISTS "approval_rule_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "box_oom_kill" DROP CONSTRAINT IF EXISTS "box_oom_kill_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "chat" DROP CONSTRAINT IF EXISTS "chat_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "chat_queue" DROP CONSTRAINT IF EXISTS "chat_queue_from_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "chat_summary" DROP CONSTRAINT IF EXISTS "chat_summary_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "container" DROP CONSTRAINT IF EXISTS "container_parent_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "conversation" DROP CONSTRAINT IF EXISTS "conversation_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "crew_rule_override" DROP CONSTRAINT IF EXISTS "crew_rule_override_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "criterion_block" DROP CONSTRAINT IF EXISTS "criterion_block_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "cron_monitor" DROP CONSTRAINT IF EXISTS "cron_monitor_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "feedback_entry" DROP CONSTRAINT IF EXISTS "feedback_entry_from_project_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "flow" DROP CONSTRAINT IF EXISTS "flow_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "hosted_db_credential" DROP CONSTRAINT IF EXISTS "hosted_db_credential_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "hosted_instance" DROP CONSTRAINT IF EXISTS "hosted_instance_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "item_attachment" DROP CONSTRAINT IF EXISTS "item_attachment_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "item_check" DROP CONSTRAINT IF EXISTS "item_check_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "item_criterion" DROP CONSTRAINT IF EXISTS "item_criterion_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "item_repo" DROP CONSTRAINT IF EXISTS "item_repo_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "merge_queue_item" DROP CONSTRAINT IF EXISTS "merge_queue_item_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "monitor_environment" DROP CONSTRAINT IF EXISTS "monitor_environment_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "public_host" DROP CONSTRAINT IF EXISTS "public_host_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "published_port" DROP CONSTRAINT IF EXISTS "published_port_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "remote_run" DROP CONSTRAINT IF EXISTS "remote_run_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "remote_run_decision" DROP CONSTRAINT IF EXISTS "remote_run_decision_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "review_digest" DROP CONSTRAINT IF EXISTS "review_digest_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "review_read" DROP CONSTRAINT IF EXISTS "review_read_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "run_move" DROP CONSTRAINT IF EXISTS "run_move_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "test_run" DROP CONSTRAINT IF EXISTS "test_run_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "test_run_result" DROP CONSTRAINT IF EXISTS "test_run_result_container_id_container_id_fk";--> statement-breakpoint
ALTER TABLE IF EXISTS "workspace_runner" DROP CONSTRAINT IF EXISTS "workspace_runner_container_id_container_id_fk";--> statement-breakpoint
DROP TABLE IF EXISTS "container";
