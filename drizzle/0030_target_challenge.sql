ALTER TABLE `plans` ADD `kind` text DEFAULT 'challenge' NOT NULL;--> statement-breakpoint
ALTER TABLE `plans` ADD `per_user_limit` integer;--> statement-breakpoint
INSERT OR IGNORE INTO `plans` (`id`, `name`, `account_size`, `price_cents`, `phase1_target`, `phase2_target`, `max_daily_loss`, `max_total_loss`, `min_trading_days`, `leverage`, `profit_split`, `is_active`, `is_popular`, `sort_order`, `kind`, `per_user_limit`, `profit_cap_enabled`, `profit_cap_pct`, `profit_cap_phases`, `floating_risk_enabled`, `floating_risk_pct`, `floating_risk_phases`, `floating_risk_action`, `created_at`) VALUES
	('target-50', 'چالش هدف ۵۰ دلاری (آشنایی)', 500, 500, 10, 10, 100, 4, 0, '1:100', 100, 1, 0, 100, 'target', 1, 0, 2, '', 1, 2, 'target1,target2', 'close', unixepoch() * 1000),
	('target-100', 'چالش هدف ۱۰۰ دلاری', 1000, 1000, 10, 10, 100, 4, 0, '1:100', 100, 1, 0, 101, 'target', NULL, 0, 2, '', 1, 2, 'target1,target2', 'close', unixepoch() * 1000),
	('target-250', 'چالش هدف ۲۵۰ دلاری', 2500, 2200, 10, 10, 100, 4, 0, '1:100', 100, 1, 0, 102, 'target', NULL, 0, 2, '', 1, 2, 'target1,target2', 'close', unixepoch() * 1000),
	('target-500', 'چالش هدف ۵۰۰ دلاری', 5000, 4500, 10, 10, 100, 4, 0, '1:100', 100, 1, 1, 103, 'target', NULL, 0, 2, '', 1, 2, 'target1,target2', 'close', unixepoch() * 1000),
	('target-1000', 'چالش هدف ۱٬۰۰۰ دلاری', 10000, 8500, 10, 10, 100, 4, 0, '1:100', 100, 1, 0, 104, 'target', NULL, 0, 2, '', 1, 2, 'target1,target2', 'close', unixepoch() * 1000),
	('target-2000', 'چالش هدف ۲٬۰۰۰ دلاری', 20000, 15900, 10, 10, 100, 4, 0, '1:100', 100, 1, 0, 105, 'target', NULL, 0, 2, '', 1, 2, 'target1,target2', 'close', unixepoch() * 1000);
