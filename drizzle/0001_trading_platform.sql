CREATE TABLE `positions` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`symbol` text NOT NULL,
	`side` text NOT NULL,
	`volume` real NOT NULL,
	`open_price` real NOT NULL,
	`open_time` integer NOT NULL,
	`sl` real,
	`tp` real,
	`status` text DEFAULT 'open' NOT NULL,
	`close_price` real,
	`close_time` integer,
	`close_reason` text,
	`profit_cents` integer,
	`commission_cents` integer DEFAULT 0 NOT NULL,
	`from_order_id` text,
	FOREIGN KEY (`account_id`) REFERENCES `trading_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `positions_account_status_idx` ON `positions` (`account_id`,`status`);--> statement-breakpoint
CREATE INDEX `positions_close_time_idx` ON `positions` (`close_time`);--> statement-breakpoint
CREATE TABLE `terminal_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `trading_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `terminal_sessions_account_idx` ON `terminal_sessions` (`account_id`);--> statement-breakpoint
CREATE TABLE `trade_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`symbol` text NOT NULL,
	`type` text NOT NULL,
	`volume` real NOT NULL,
	`price` real NOT NULL,
	`sl` real,
	`tp` real,
	`status` text DEFAULT 'pending' NOT NULL,
	`position_id` text,
	`cancel_reason` text,
	`created_at` integer NOT NULL,
	`done_at` integer,
	FOREIGN KEY (`account_id`) REFERENCES `trading_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `trade_orders_account_status_idx` ON `trade_orders` (`account_id`,`status`);--> statement-breakpoint
ALTER TABLE `trading_accounts` ADD `equity_cents` integer;--> statement-breakpoint
ALTER TABLE `trading_accounts` ADD `equity_updated_at` integer;--> statement-breakpoint
ALTER TABLE `trading_accounts` ADD `day_start_balance_cents` integer;--> statement-breakpoint
ALTER TABLE `trading_accounts` ADD `day_key` text;--> statement-breakpoint
ALTER TABLE `trading_accounts` ADD `target_reached_at` integer;