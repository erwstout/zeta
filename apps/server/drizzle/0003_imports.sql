ALTER TABLE `import_jobs` ADD `label` text;--> statement-breakpoint
ALTER TABLE `import_jobs` ADD `progress_done` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `import_jobs` ADD `progress_total` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `import_jobs` ADD `counts` text DEFAULT '{"auto":0,"review":0,"notFound":0}' NOT NULL;--> statement-breakpoint
ALTER TABLE `import_jobs` ADD `notice` text;--> statement-breakpoint
ALTER TABLE `library_entries` ADD `steam_app_id` integer;--> statement-breakpoint
ALTER TABLE `library_entries` ADD `steam_minutes` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `library_entries_steam_uq` ON `library_entries` (`steam_app_id`);