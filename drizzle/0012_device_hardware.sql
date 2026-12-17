CREATE TABLE `device_profiles` (
	`fingerprint` text PRIMARY KEY NOT NULL,
	`hardware_id` text,
	`profile` text NOT NULL,
	`webdriver` integer DEFAULT false NOT NULL,
	`last_ip` text,
	`reports` integer DEFAULT 1 NOT NULL,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `device_profiles_hardware_idx` ON `device_profiles` (`hardware_id`);--> statement-breakpoint
ALTER TABLE `login_events` ADD `hardware_id` text;--> statement-breakpoint
CREATE INDEX `login_events_hardware_idx` ON `login_events` (`hardware_id`);--> statement-breakpoint
ALTER TABLE `positions` ADD `open_hardware_id` text;--> statement-breakpoint
ALTER TABLE `trade_orders` ADD `placed_hardware_id` text;