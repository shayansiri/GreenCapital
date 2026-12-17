PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`account_size` integer NOT NULL,
	`price_cents` integer NOT NULL,
	`phase1_target` real NOT NULL,
	`phase2_target` real NOT NULL,
	`max_daily_loss` real NOT NULL,
	`max_total_loss` real NOT NULL,
	`min_trading_days` integer NOT NULL,
	`leverage` text NOT NULL,
	`profit_split` integer NOT NULL,
	`platform` text DEFAULT 'گرین تریدر' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`is_popular` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_plans`("id", "name", "account_size", "price_cents", "phase1_target", "phase2_target", "max_daily_loss", "max_total_loss", "min_trading_days", "leverage", "profit_split", "platform", "is_active", "is_popular", "sort_order", "created_at") SELECT "id", "name", "account_size", "price_cents", "phase1_target", "phase2_target", "max_daily_loss", "max_total_loss", "min_trading_days", "leverage", "profit_split", "platform", "is_active", "is_popular", "sort_order", "created_at" FROM `plans`;--> statement-breakpoint
DROP TABLE `plans`;--> statement-breakpoint
ALTER TABLE `__new_plans` RENAME TO `plans`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
UPDATE `plans` SET `platform` = 'گرین تریدر' WHERE `platform` = 'سبزینه تریدر';--> statement-breakpoint
UPDATE `trading_accounts` SET `platform` = 'گرین تریدر' WHERE `platform` = 'سبزینه تریدر';--> statement-breakpoint
UPDATE `trading_accounts` SET `server` = 'GreenCapital-Live' WHERE `server` = 'Sabzineh-Live';--> statement-breakpoint
UPDATE `users` SET `name` = 'مدیر گرین کپیتال' WHERE `name` = 'مدیر سبزینه' AND `role` = 'admin';