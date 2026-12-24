ALTER TABLE `games` ADD `released_on` text;--> statement-breakpoint
ALTER TABLE `games` ADD `studios` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `games` ADD `game_modes` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
-- Studios are already known for games Discover has details of.
UPDATE `games` SET `studios` = (SELECT json_group_array(json_extract(d.value, '$.name')) FROM json_each(`games`.`discover_meta`, '$.developers') AS d) WHERE `discover_meta` IS NOT NULL;--> statement-breakpoint
-- The rest isn't: have the details fetched again soon after startup, not when they turn 30 days old.
UPDATE `games` SET `discover_meta_at` = NULL;
