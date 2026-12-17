CREATE TABLE `instrument_settings` (
	`symbol` text PRIMARY KEY NOT NULL,
	`commission_per_lot` real,
	`ask_markup_pips` real DEFAULT 0 NOT NULL,
	`updated_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `positions` ADD `commission_per_lot` real;