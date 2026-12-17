CREATE TABLE `balance_adjustments` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `trading_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `balance_adjustments_account_idx` ON `balance_adjustments` (`account_id`);--> statement-breakpoint
ALTER TABLE `discount_codes` ADD `plan_ids` text;--> statement-breakpoint
ALTER TABLE `trading_accounts` ADD `profit_cap_day` text;--> statement-breakpoint
ALTER TABLE `users` ADD `banned_at` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `ban_reason` text;--> statement-breakpoint
UPDATE `plans` SET `profit_split` = 80;
