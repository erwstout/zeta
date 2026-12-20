CREATE TABLE `discover_pool` (
	`igdb_id` integer PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`release_year` integer,
	`release_date` integer,
	`rating_count` integer DEFAULT 0 NOT NULL,
	`cover_image_id` text,
	`hero_image_id` text,
	`genres` text DEFAULT '[]' NOT NULL,
	`summary` text,
	`why` text NOT NULL,
	`score` real NOT NULL
);
--> statement-breakpoint
CREATE INDEX `discover_pool_score_idx` ON `discover_pool` (`score`);--> statement-breakpoint
-- Refresh Discover soon, so the new pool fills.
DELETE FROM `settings` WHERE `key` = 'discoverRefreshedAt';