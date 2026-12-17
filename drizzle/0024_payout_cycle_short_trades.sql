ALTER TABLE `positions` ADD `voided_profit_cents` integer;--> statement-breakpoint
INSERT INTO `rule_sets` (`id`, `version`, `items`, `created_by`, `created_at`)
SELECT
	lower(hex(randomblob(16))),
	CASE
		WHEN EXISTS (SELECT 1 FROM `rule_sets` WHERE `version` = '1405-09-01')
		THEN '1405-09-01.' || ((SELECT count(*) FROM `rule_sets` WHERE `version` LIKE '1405-09-01.%') + 2)
		ELSE '1405-09-01'
	END,
	(
		SELECT json_group_array(json(x.`v`) ORDER BY x.`ord`)
		FROM (
			SELECT e.`value` AS `v`, e.`key` * 4 AS `ord` FROM json_each(`latest`.`items`) AS e
			UNION ALL
			SELECT '{"kind":"rule","id":"r-short","text":"سود معاملاتی که **کمتر از ۳۰ ثانیه** پس از باز شدن بسته شوند، در فاز ۱، فاز ۲ و حساب واقعی **!!محاسبه نمی‌شود!!**، اما ضرر آن‌ها محاسبه می‌شود. این قانون برای بستن بخشی از حجم پوزیشن هم برقرار است.","bold":false,"color":"default","important":true,"place":"both"}', coalesce(
				(SELECT n.`key` FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') = 'r-news'),
				json_array_length(`latest`.`items`)
			) * 4 + 1
			UNION ALL
			SELECT '{"kind":"rule","id":"r-payout-cycle","text":"پس از اولین برداشت، **هر ۱۴ روز یک بار** می‌توانید درخواست برداشت سود ثبت کنید؛ این ۱۴ روز از تاریخ ثبت آخرین درخواست برداشت حساب می‌شود.","bold":false,"color":"default","important":false,"place":"both"}', coalesce(
				(SELECT n.`key` FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') = 'r-payout'),
				json_array_length(`latest`.`items`)
			) * 4 + 2
		) AS x
	),
	NULL,
	CAST(unixepoch('subsec') * 1000 AS integer)
FROM (SELECT `items` FROM `rule_sets` ORDER BY `created_at` DESC, `rowid` DESC LIMIT 1) AS `latest`
WHERE json_valid(`latest`.`items`)
	AND json_array_length(`latest`.`items`) <= 98
	AND NOT EXISTS (
		SELECT 1 FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') IN ('r-short', 'r-payout-cycle')
	);
