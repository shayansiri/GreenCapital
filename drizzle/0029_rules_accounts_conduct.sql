INSERT INTO `rule_sets` (`id`, `version`, `items`, `created_by`, `created_at`)
SELECT
	lower(hex(randomblob(16))),
	CASE
		WHEN EXISTS (SELECT 1 FROM `rule_sets` WHERE `version` = '1405-09-10')
		THEN '1405-09-10.' || ((SELECT count(*) FROM `rule_sets` WHERE `version` LIKE '1405-09-10.%') + 2)
		ELSE '1405-09-10'
	END,
	(
		SELECT json_group_array(json(x.`v`) ORDER BY x.`ord`)
		FROM (
			SELECT e.`value` AS `v`, e.`key` * 8 AS `ord` FROM json_each(`latest`.`items`) AS e
			UNION ALL
			SELECT '{"kind":"rule","id":"r-third-party","text":"معامله در حساب شما توسط شخص دیگر، استفاده از خدمات «پاس کردن چالش» و سپردن مدیریت حساب به دیگران **ممنوع** است.","bold":false,"color":"default","important":true,"place":"both"}', coalesce(
				(SELECT n.`key` FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') = 'r-abuse'),
				json_array_length(`latest`.`items`)
			) * 8 + 1
			UNION ALL
			SELECT '{"kind":"rule","id":"r-identity","text":"هر نفر فقط یک کاربر با اطلاعات واقعی خودش دارد و ساخت چند کاربر برای یک نفر **ممنوع** است؛ دستگاه، IP، شماره تلفن، کارت بانکی و کیف پول مشترک بین کاربران بررسی می‌شود.","bold":false,"color":"default","important":true,"place":"both"}', coalesce(
				(SELECT n.`key` FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') = 'r-abuse'),
				json_array_length(`latest`.`items`)
			) * 8 + 2
			UNION ALL
			SELECT '{"kind":"rule","id":"r-gambling","text":"معاملات قماری **ممنوع** است؛ مانند ریسک کل حساب روی یک معامله، حجم نامتناسب با بالانس، یا دو برابر کردن پیاپی حجم پس از ضرر (مارتینگل).","bold":false,"color":"default","important":false,"place":"both"}', coalesce(
				(SELECT n.`key` FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') = 'r-abuse'),
				json_array_length(`latest`.`items`)
			) * 8 + 3
			UNION ALL
			SELECT '{"kind":"rule","id":"r-bot","text":"ارسال معامله با ربات یا اسکریپت به‌جای خود پلتفرم گرین تریدر **ممنوع** است.","bold":false,"color":"default","important":false,"place":"both"}', coalesce(
				(SELECT n.`key` FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') = 'r-abuse'),
				json_array_length(`latest`.`items`)
			) * 8 + 4
			UNION ALL
			SELECT '{"kind":"rule","id":"r-penalty","text":"در صورت هر یک از تخلف‌های بالا، بسته به شدت آن، **سود کسر می‌شود، حساب ناموفق می‌شود یا کاربر مسدود می‌شود**.","bold":false,"color":"default","important":true,"place":"both"}', coalesce(
				(SELECT n.`key` FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') = 'r-abuse'),
				json_array_length(`latest`.`items`)
			) * 8 + 5
			UNION ALL
			SELECT '{"kind":"heading","id":"h-accounts","text":"تعداد حساب‌ها"}', coalesce(
				(SELECT n.`key` FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') = 'r-kyc'),
				json_array_length(`latest`.`items`)
			) * 8 + 1
			UNION ALL
			SELECT '{"kind":"rule","id":"r-accounts","text":"هر نفر هم‌زمان حداکثر **۲ حساب واقعی** فعال و در مرحله چالش (فاز ۱ و فاز ۲) حداکثر **۴ حساب** خریداری‌شده و فعال می‌تواند داشته باشد. تا وقتی ۴ حساب چالش فعال دارید خرید چالش جدید ممکن نیست و تا وقتی ۲ حساب واقعی فعال دارید حساب واقعی سوم صادر نمی‌شود؛ با پایان یکی از حساب‌ها (پاس شدن، ناموفق شدن یا تسویه) این محدودیت برداشته می‌شود.","bold":false,"color":"default","important":true,"place":"both"}', coalesce(
				(SELECT n.`key` FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') = 'r-kyc'),
				json_array_length(`latest`.`items`)
			) * 8 + 2
		) AS x
	),
	NULL,
	CAST(unixepoch('subsec') * 1000 AS integer)
FROM (SELECT `items` FROM `rule_sets` ORDER BY `created_at` DESC, `rowid` DESC LIMIT 1) AS `latest`
WHERE json_valid(`latest`.`items`)
	AND json_array_length(`latest`.`items`) <= 93
	AND NOT EXISTS (
		SELECT 1 FROM json_each(`latest`.`items`) AS n WHERE json_extract(n.`value`, '$.id') IN ('r-third-party', 'r-identity', 'r-gambling', 'r-bot', 'r-penalty', 'r-accounts', 'h-accounts')
	);
