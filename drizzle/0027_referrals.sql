CREATE TABLE `referral_rewards` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`period` text NOT NULL,
	`rank` integer,
	`invites` integer NOT NULL,
	`plan_id` text NOT NULL,
	`order_id` text,
	`created_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referral_rewards_once` ON `referral_rewards` (`kind`,`period`,`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `referral_rewards_rank` ON `referral_rewards` (`kind`,`period`,`rank`);--> statement-breakpoint
CREATE INDEX `referral_rewards_user_idx` ON `referral_rewards` (`user_id`);--> statement-breakpoint
ALTER TABLE `users` ADD `referral_code` text;--> statement-breakpoint
ALTER TABLE `users` ADD `referred_by` text;--> statement-breakpoint
ALTER TABLE `users` ADD `referral_voided_at` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `referral_void_reason` text;--> statement-breakpoint
CREATE UNIQUE INDEX `users_referral_code_unique` ON `users` (`referral_code`);--> statement-breakpoint
CREATE INDEX `users_referred_by_idx` ON `users` (`referred_by`);