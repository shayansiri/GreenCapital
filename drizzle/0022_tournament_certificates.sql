ALTER TABLE `tournament_entries` ADD `certificate_name` text;--> statement-breakpoint
ALTER TABLE `tournament_entries` ADD `certificate_issued_on` text;--> statement-breakpoint
ALTER TABLE `tournament_entries` ADD `certificate_number` text;--> statement-breakpoint
ALTER TABLE `tournament_entries` ADD `certificate_public` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tournament_entries` ADD `certificate_version` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `tournament_entries_certificate_unique` ON `tournament_entries` (`certificate_number`);