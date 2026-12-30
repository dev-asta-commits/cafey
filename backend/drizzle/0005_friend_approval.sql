DROP INDEX "friendship_pair";--> statement-breakpoint
ALTER TABLE "friendship" ALTER COLUMN "status" SET DEFAULT 'pending';--> statement-breakpoint
-- Older clients could create both directions. Preserve blocks first, then existing friends.
WITH ranked AS (
  SELECT id, row_number() OVER (
    PARTITION BY least(user_id, friend_id), greatest(user_id, friend_id)
    ORDER BY CASE status WHEN 'blocked' THEN 0 WHEN 'accepted' THEN 1 ELSE 2 END, created_at, id
  ) AS position
  FROM friendship
)
DELETE FROM friendship WHERE id IN (SELECT id FROM ranked WHERE position > 1);--> statement-breakpoint
CREATE UNIQUE INDEX "friendship_unordered_pair" ON "friendship" USING btree ((least("user_id", "friend_id")),(greatest("user_id", "friend_id")));
