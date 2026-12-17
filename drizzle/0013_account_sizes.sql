INSERT INTO `plans` (`id`, `name`, `account_size`, `price_cents`, `phase1_target`, `phase2_target`, `max_daily_loss`, `max_total_loss`, `min_trading_days`, `leverage`, `profit_split`, `platform`, `is_active`, `is_popular`, `sort_order`, `created_at`)
SELECT
	lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
	s.column2, s.column1, s.column3,
	b.phase1_target, b.phase2_target, b.max_daily_loss, b.max_total_loss, b.min_trading_days, b.leverage, b.profit_split, b.platform,
	1, 0, 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM (VALUES
	(1000, 'چالش ۱ هزار دلاری', 1500),
	(2000, 'چالش ۲ هزار دلاری', 2500),
	(3000, 'چالش ۳ هزار دلاری', 3500),
	(5000, 'چالش ۵ هزار دلاری', 4900),
	(7000, 'چالش ۷ هزار دلاری', 6500)
) AS s
JOIN (SELECT * FROM `plans` WHERE `id` <> 'demo-plan' ORDER BY `is_active` DESC, `account_size` ASC LIMIT 1) AS b
WHERE NOT EXISTS (SELECT 1 FROM `plans` AS p WHERE p.`account_size` = s.column1 AND p.`id` <> 'demo-plan');
--> statement-breakpoint
UPDATE `plans` SET `is_active` = 0, `is_popular` = 0 WHERE `id` <> 'demo-plan' AND `account_size` NOT IN (1000, 2000, 3000, 5000, 7000, 10000, 25000);
--> statement-breakpoint
UPDATE `plans`
SET `is_active` = 1,
	`sort_order` = CASE `account_size` WHEN 1000 THEN 1 WHEN 2000 THEN 2 WHEN 3000 THEN 3 WHEN 5000 THEN 4 WHEN 7000 THEN 5 WHEN 10000 THEN 6 ELSE 7 END
WHERE `id` <> 'demo-plan' AND `account_size` IN (1000, 2000, 3000, 5000, 7000, 10000, 25000);
--> statement-breakpoint
UPDATE `plans` SET `is_popular` = 1
WHERE `id` <> 'demo-plan' AND `account_size` = 5000
	AND NOT EXISTS (SELECT 1 FROM `plans` WHERE `is_popular` = 1 AND `is_active` = 1 AND `id` <> 'demo-plan');
