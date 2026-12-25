ALTER TABLE `games` ADD `critics_score` integer;--> statement-breakpoint
ALTER TABLE `games` ADD `critics_count` integer;--> statement-breakpoint
ALTER TABLE `games` ADD `players_score` integer;--> statement-breakpoint
ALTER TABLE `games` ADD `players_count` integer;--> statement-breakpoint
-- No saved game has ratings yet: have the details fetched again soon after startup, not when they turn 30 days old.
UPDATE `games` SET `discover_meta_at` = NULL;
