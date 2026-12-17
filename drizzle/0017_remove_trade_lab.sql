UPDATE `tournaments`
SET `rules` = json_set(`rules`, '$.perks', json((
	SELECT json_group_array(CASE WHEN p.`value` LIKE '%Trade Lab%' THEN '' ELSE p.`value` END)
	FROM json_each(`tournaments`.`rules`, '$.perks') AS p
)))
WHERE `rules` LIKE '%Trade Lab%';
--> statement-breakpoint
UPDATE `tournaments`
SET `results` = json_set(`results`, '$.allocation.awards', json((
	SELECT json_group_array(CASE WHEN json_extract(a.`value`, '$.perk') LIKE '%Trade Lab%' THEN json_set(a.`value`, '$.perk', NULL) ELSE json(a.`value`) END)
	FROM json_each(`tournaments`.`results`, '$.allocation.awards') AS a
)))
WHERE `results` LIKE '%Trade Lab%';
--> statement-breakpoint
UPDATE `tournament_entries` SET `perk` = NULL WHERE `perk` LIKE '%Trade Lab%';
