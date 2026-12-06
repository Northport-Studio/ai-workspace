-- Every key date becomes a point of its cycle, before the column goes.
UPDATE "cycle" SET "phases" = (
	SELECT coalesce(jsonb_agg(jsonb_build_object('id', 'm' || m.i, 'kind', 'point', 'name', m.v->>'label', 'from', m.v->>'on') ORDER BY m.i), '[]'::jsonb)
	FROM jsonb_array_elements("cycle"."milestones") WITH ORDINALITY AS m(v, i)
	WHERE coalesce(m.v->>'label', '') <> '' AND m.v->>'on' ~ '^\d{4}-\d{2}-\d{2}$'
) WHERE jsonb_array_length("milestones") > 0;--> statement-breakpoint
ALTER TABLE "cycle" DROP COLUMN "milestones";
