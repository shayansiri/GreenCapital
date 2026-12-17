CREATE TABLE `rule_sets` (
	`id` text PRIMARY KEY NOT NULL,
	`version` text NOT NULL,
	`items` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rule_sets_version_unique` ON `rule_sets` (`version`);--> statement-breakpoint
CREATE INDEX `rule_sets_created_idx` ON `rule_sets` (`created_at`);