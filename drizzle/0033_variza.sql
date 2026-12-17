CREATE TABLE `variza_links` (
	`order_id` text PRIMARY KEY NOT NULL REFERENCES `orders`(`id`) ON DELETE cascade,
	`status` text NOT NULL,
	`amount_toman` integer NOT NULL,
	`return_url` text NOT NULL,
	`title` text NOT NULL,
	`expires_in` text NOT NULL,
	`request` text NOT NULL,
	`slug` text,
	`pay_url` text,
	`expires_at` integer,
	`reason` text,
	`paid_amount` integer,
	`attempt_code` text,
	`paid_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `variza_links_slug_unique` ON `variza_links` (`slug`);
--> statement-breakpoint
CREATE TABLE `variza_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`event` text,
	`slug` text,
	`body` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`reason` text,
	`order_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
