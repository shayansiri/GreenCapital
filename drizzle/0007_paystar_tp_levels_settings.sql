CREATE TABLE `site_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `orders` ADD `gateway_ref` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `gateway_amount_rial` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `gateway_card` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `gateway_tracking` text;--> statement-breakpoint
CREATE INDEX `orders_gateway_ref_idx` ON `orders` (`gateway_ref`);--> statement-breakpoint
ALTER TABLE `positions` ADD `tp_levels` text;