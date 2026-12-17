CREATE TABLE `tournament_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`tournament_id` text NOT NULL,
	`user_id` text NOT NULL,
	`order_id` text NOT NULL,
	`account_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`disqualified_reason` text,
	`disqualified_by` text,
	`rank` integer,
	`prize_cents` integer,
	`perk` text,
	`payout_status` text DEFAULT 'none' NOT NULL,
	`payout_method` text,
	`payout_address` text,
	`payout_ref` text,
	`paid_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tournament_id`) REFERENCES `tournaments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `trading_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`disqualified_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tournament_entries_order_id_unique` ON `tournament_entries` (`order_id`);--> statement-breakpoint
CREATE INDEX `tournament_entries_tournament_idx` ON `tournament_entries` (`tournament_id`,`status`);--> statement-breakpoint
CREATE INDEX `tournament_entries_user_idx` ON `tournament_entries` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `tournament_entries_account_unique` ON `tournament_entries` (`account_id`);--> statement-breakpoint
CREATE TABLE `tournaments` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`registration_ends_at` integer,
	`starting_balance` integer NOT NULL,
	`leverage` text NOT NULL,
	`entry_fee_cents` integer DEFAULT 0 NOT NULL,
	`max_entries` integer,
	`jackpot_base_cents` integer DEFAULT 0 NOT NULL,
	`secondary_base_cents` integer DEFAULT 0 NOT NULL,
	`jackpot_carry_cents` integer DEFAULT 0 NOT NULL,
	`secondary_carry_cents` integer DEFAULT 0 NOT NULL,
	`jackpot_fee_pct` real DEFAULT 0 NOT NULL,
	`secondary_fee_pct` real DEFAULT 0 NOT NULL,
	`rules` text NOT NULL,
	`results` text,
	`carried_from_id` text,
	`created_by` text,
	`finalized_at` integer,
	`published_at` integer,
	`updated_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `tournaments_status_idx` ON `tournaments` (`status`);--> statement-breakpoint
ALTER TABLE `positions` ADD `worst_cents` integer;--> statement-breakpoint
ALTER TABLE `trading_accounts` ADD `max_drawdown_bp` integer;--> statement-breakpoint
ALTER TABLE `trading_accounts` ADD `max_daily_drawdown_bp` integer;