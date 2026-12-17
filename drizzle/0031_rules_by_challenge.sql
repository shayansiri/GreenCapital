INSERT INTO `rule_sets` (`id`, `version`, `items`, `created_by`, `created_at`)
SELECT
	lower(hex(randomblob(16))),
	CASE
		WHEN EXISTS (SELECT 1 FROM `rule_sets` WHERE `version` = '1405-09-12')
		THEN '1405-09-12.' || ((SELECT count(*) FROM `rule_sets` WHERE `version` LIKE '1405-09-12.%') + 2)
		ELSE '1405-09-12'
	END,
	(
		SELECT json_group_array(json(x.`v`) ORDER BY x.`ord`)
		FROM (
			SELECT
				CASE
					WHEN json_extract(e.`value`, '$.kind') = 'rule' AND json_extract(e.`value`, '$.scope') IS NULL AND json_extract(e.`value`, '$.id') IN ('r-equity', 'r-daily', 'r-cap', 'r-pass', 'r-chain', 'r-kyc', 'r-accounts', 'r-news', 'r-short', 'r-payout', 'r-payout-cycle', 'r-refund')
					THEN json_set(e.`value`, '$.scope', 'challenge')
					ELSE e.`value`
				END AS `v`,
				e.`key` * 8 AS `ord`
			FROM json_each(`latest`.`items`) AS e
			UNION ALL
			SELECT '{"kind":"heading","id":"h-target","text":"هدف، حد ضرر و مهلت"}', -100
			UNION ALL
			SELECT '{"kind":"rule","id":"r-t-goal","text":"هر چالش هدف دو مرحله دارد: «مرحله چالش» و «مرحله پرداخت». هدف هر مرحله **۱۰٪ بالانس اسمی** است و بالانس اسمی ۱۰ برابر جایزه است. **با رسیدن اکوییتی به هدف، همه معاملات بسته و مرحله خودکار پاس می‌شود** و حساب مرحله پرداخت همان لحظه صادر می‌شود.","bold":false,"color":"default","important":false,"place":"both","scope":"target"}', -99
			UNION ALL
			SELECT '{"kind":"rule","id":"r-t-loss","text":"حد ضرر ثابت **۴٪ بالانس اولیه** است، با سود بالا نمی‌رود و بر اساس اکوییتی (همراه با سود و زیان پوزیشن‌های باز) لحظه‌به‌لحظه کنترل می‌شود. **با رسیدن به آن، همه معاملات بسته و مرحله !!ناموفق!! می‌شود.**","bold":false,"color":"default","important":true,"place":"both","scope":"target"}', -98
			UNION ALL
			SELECT '{"kind":"rule","id":"r-t-risk","text":"**ریسک هم‌زمان:** ضرر شناور همه پوزیشن‌های باز (همراه با کمیسیون) نباید به **۲٪ آخرین بالانس** برسد؛ با رسیدن به آن همه پوزیشن‌های باز بسته می‌شوند، ولی حساب فعال می‌ماند.","bold":false,"color":"default","important":false,"place":"both","scope":"target"}', -97
			UNION ALL
			SELECT '{"kind":"rule","id":"r-t-free","text":"چالش هدف **حد ضرر روزانه، سقف سود روزانه و حداقل روز معامله ندارد**.","bold":false,"color":"default","important":false,"place":"both","scope":"target"}', -96
			UNION ALL
			SELECT '{"kind":"rule","id":"r-t-time","text":"هر مرحله از زمان صدور حساب **۹۰ روز** مهلت دارد؛ اگر تا پایان مهلت به هدف نرسید، مرحله بدون پاس بسته می‌شود.","bold":false,"color":"default","important":false,"place":"both","scope":"target"}', -95
			UNION ALL
			SELECT '{"kind":"heading","id":"h-target-prize","text":"جایزه و خرید چالش هدف"}', -94
			UNION ALL
			SELECT '{"kind":"rule","id":"r-t-prize","text":"جایزه همان مبلغ هدف است و **فقط یک بار** پرداخت می‌شود: پس از پاس «مرحله پرداخت»، با تیکت «دریافت جایزه چالش هدف» و پس از احراز هویت، به کیف پول تتر (TRC20 یا BEP20) واریز و حساب بسته می‌شود.","bold":false,"color":"default","important":true,"place":"both","scope":"target"}', -93
			UNION ALL
			SELECT '{"kind":"rule","id":"r-t-limit","text":"چالش آشنایی برای هر نفر فقط یک بار و هر سایز دیگر حداکثر **۵ بار در ۳۰ روز** قابل خرید است. حساب‌های چالش هدف در سقف حساب‌های چالش دو فازی شمرده نمی‌شوند.","bold":false,"color":"default","important":false,"place":"both","scope":"target"}', -92
			UNION ALL
			SELECT '{"kind":"rule","id":"r-t-news","text":"در مراحلی از چالش هدف که معامله روی خبر ممنوع است (جدول قوانین هر سایز)، معاملات باز نمادهای ارز هر خبر مهم **۲ دقیقه قبل از خبر خودکار بسته می‌شوند** و تا ۲ دقیقه بعد از خبر معامله تازه‌ای روی آن‌ها باز نمی‌شود. فهرست اخبار در گرین تریدر نمایش داده می‌شود.","bold":false,"color":"default","important":false,"place":"both","scope":"target"}', coalesce(
				(SELECT n.`key` FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') = 'r-short'),
				json_array_length(`latest`.`items`)
			) * 8 + 1
			UNION ALL
			SELECT '{"kind":"rule","id":"r-t-short","text":"سود معاملاتی که **کمتر از ۳۰ ثانیه** پس از باز شدن بسته شوند، در هر دو مرحله چالش هدف **!!محاسبه نمی‌شود!!**، اما ضرر آن‌ها محاسبه می‌شود. این قانون برای بستن بخشی از حجم پوزیشن هم برقرار است.","bold":false,"color":"default","important":true,"place":"both","scope":"target"}', coalesce(
				(SELECT n.`key` FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') = 'r-short'),
				json_array_length(`latest`.`items`)
			) * 8 + 2
			UNION ALL
			SELECT '{"kind":"rule","id":"r-t-hedge","text":"در چالش هدف، هج بین حساب‌های خودتان یا با دیگران **ممنوع** است.","bold":false,"color":"default","important":false,"place":"both","scope":"target"}', coalesce(
				(SELECT n.`key` FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') = 'r-short'),
				json_array_length(`latest`.`items`)
			) * 8 + 3
		) AS x
	),
	NULL,
	CAST(unixepoch('subsec') * 1000 AS integer)
FROM (SELECT `items` FROM `rule_sets` ORDER BY `created_at` DESC, `rowid` DESC LIMIT 1) AS `latest`
WHERE json_valid(`latest`.`items`)
	AND json_array_length(`latest`.`items`) <= 88
	AND NOT EXISTS (
		SELECT 1 FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') IN ('h-target', 'r-t-goal', 'r-t-loss', 'r-t-risk', 'r-t-free', 'r-t-time', 'h-target-prize', 'r-t-prize', 'r-t-limit', 'r-t-news', 'r-t-short', 'r-t-hedge')
	);
