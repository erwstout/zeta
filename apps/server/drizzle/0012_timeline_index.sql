DROP INDEX `games_title_idx`;--> statement-breakpoint
DROP INDEX `library_entries_status_idx`;--> statement-breakpoint
CREATE INDEX `play_sessions_played_idx` ON `play_sessions` (`played_on`,`id`);