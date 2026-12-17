CREATE TABLE `news_events` (
	`id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`currency` text NOT NULL,
	`title` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `news_events_at_idx` ON `news_events` (`at`);--> statement-breakpoint
ALTER TABLE `plans` ADD `news_phases` text DEFAULT 'funded' NOT NULL;--> statement-breakpoint
UPDATE `plans` SET `news_phases` = 'target1,target2' WHERE `kind` = 'target';