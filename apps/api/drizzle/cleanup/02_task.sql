-- DM44 cleanup 2 of 5 (gated): the `task` table, merged into `item` (DM11). Its only inbound key was `item.task_id`
-- (step 1). No CASCADE: a foreign key added since makes this fail instead of being dropped unseen.
DROP TABLE IF EXISTS "task";
