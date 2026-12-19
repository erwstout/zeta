CREATE TABLE `discover_hidden` (
	`key` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`reason` text,
	`genre` text,
	`hidden_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `discover_picks` (
	`igdb_id` integer PRIMARY KEY NOT NULL,
	`row` text NOT NULL,
	`position` integer NOT NULL,
	`title` text NOT NULL,
	`release_year` integer,
	`release_date` integer,
	`rating_count` integer DEFAULT 0 NOT NULL,
	`cover_image_id` text,
	`genres` text DEFAULT '[]' NOT NULL,
	`summary` text,
	`why` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `discover_picks_row_idx` ON `discover_picks` (`row`,`position`);--> statement-breakpoint
ALTER TABLE `games` ADD `discover_meta` text;--> statement-breakpoint
ALTER TABLE `games` ADD `discover_meta_at` text;