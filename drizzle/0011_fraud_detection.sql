CREATE TABLE `fraud_alert_users` (
	`alert_id` text NOT NULL,
	`user_id` text NOT NULL,
	FOREIGN KEY (`alert_id`) REFERENCES `fraud_alerts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fraud_alert_users_pk` ON `fraud_alert_users` (`alert_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `fraud_alert_users_user_idx` ON `fraud_alert_users` (`user_id`);--> statement-breakpoint
CREATE TABLE `fraud_alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`severity` text NOT NULL,
	`key` text NOT NULL,
	`title` text NOT NULL,
	`evidence` text DEFAULT '{}' NOT NULL,
	`account_ids` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`note` text,
	`reviewed_by` text,
	`reviewed_at` integer,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	FOREIGN KEY (`reviewed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fraud_alerts_key_unique` ON `fraud_alerts` (`key`);--> statement-breakpoint
CREATE INDEX `fraud_alerts_status_idx` ON `fraud_alerts` (`status`);--> statement-breakpoint
ALTER TABLE `login_events` ADD `device_id` text;--> statement-breakpoint
ALTER TABLE `login_events` ADD `fingerprint` text;--> statement-breakpoint
CREATE INDEX `login_events_device_idx` ON `login_events` (`device_id`);--> statement-breakpoint
CREATE INDEX `login_events_fingerprint_idx` ON `login_events` (`fingerprint`);--> statement-breakpoint
ALTER TABLE `positions` ADD `open_device_id` text;--> statement-breakpoint
ALTER TABLE `positions` ADD `open_fingerprint` text;--> statement-breakpoint
ALTER TABLE `positions` ADD `close_ip` text;--> statement-breakpoint
ALTER TABLE `positions` ADD `close_user_agent` text;--> statement-breakpoint
ALTER TABLE `positions` ADD `close_device_id` text;--> statement-breakpoint
ALTER TABLE `positions` ADD `close_fingerprint` text;--> statement-breakpoint
ALTER TABLE `trade_orders` ADD `placed_device_id` text;--> statement-breakpoint
ALTER TABLE `trade_orders` ADD `placed_fingerprint` text;