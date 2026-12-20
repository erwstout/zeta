ALTER TABLE `games` ADD `custom_cover_path` text;--> statement-breakpoint
ALTER TABLE `games` ADD `custom_hero_path` text;--> statement-breakpoint
-- A manual game's cover could only have come from an upload.
UPDATE `games` SET `custom_cover_path` = `cover_path`, `cover_path` = NULL WHERE `source` = 'manual' AND `cover_path` IS NOT NULL;
