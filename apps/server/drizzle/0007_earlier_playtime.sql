ALTER TABLE `library_entries` ADD `earlier_minutes` integer;--> statement-breakpoint
ALTER TABLE `library_entries` ADD `earlier_until` text;--> statement-breakpoint
-- File imports used to put outside playtime in one big "Imported playtime" session.
-- It becomes earlier playtime, counted up to that session's date, and the session goes.
-- Matched by its note, so a session edited by hand that kept that note moves too
-- (one ticked "finished" stays). 600000 = MAX_EARLIER_MINUTES (10,000 hours).
UPDATE `library_entries` SET
  `earlier_minutes` = (SELECT min(sum(`minutes`), 600000) FROM `play_sessions` WHERE `entry_id` = `library_entries`.`id` AND `note` = 'Imported playtime' AND `finished` = 0 AND `minutes` IS NOT NULL),
  `earlier_until` = (SELECT max(`played_on`) FROM `play_sessions` WHERE `entry_id` = `library_entries`.`id` AND `note` = 'Imported playtime' AND `finished` = 0 AND `minutes` IS NOT NULL)
WHERE EXISTS (SELECT 1 FROM `play_sessions` WHERE `entry_id` = `library_entries`.`id` AND `note` = 'Imported playtime' AND `finished` = 0 AND `minutes` IS NOT NULL);--> statement-breakpoint
DELETE FROM `play_sessions` WHERE `note` = 'Imported playtime' AND `finished` = 0 AND `minutes` IS NOT NULL;
