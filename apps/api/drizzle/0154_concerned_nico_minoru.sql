ALTER TABLE "agent_usage" ADD COLUMN "account_id" text;--> statement-breakpoint
ALTER TABLE "agent_usage" ADD COLUMN "agent_id" text;--> statement-breakpoint
CREATE INDEX "agent_usage_account_idx" ON "agent_usage" USING btree ("account_id","created_at");