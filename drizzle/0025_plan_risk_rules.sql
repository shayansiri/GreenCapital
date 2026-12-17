ALTER TABLE `plans` ADD `profit_cap_enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `plans` ADD `profit_cap_pct` real DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE `plans` ADD `profit_cap_phases` text DEFAULT 'phase1,phase2,funded' NOT NULL;--> statement-breakpoint
ALTER TABLE `plans` ADD `floating_risk_enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `plans` ADD `floating_risk_pct` real DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE `plans` ADD `floating_risk_phases` text DEFAULT 'phase1,phase2,funded' NOT NULL;--> statement-breakpoint
ALTER TABLE `plans` ADD `floating_risk_action` text DEFAULT 'close' NOT NULL;--> statement-breakpoint
UPDATE `plans` SET
	`profit_cap_enabled` = CASE WHEN json_extract(r.`value`, '$.profitCap.enabled') = 1
		AND (json_extract(r.`value`, '$.profitCap.plans') = 'all' OR EXISTS (SELECT 1 FROM json_each(r.`value`, '$.profitCap.plans') AS e WHERE e.`value` = `plans`.`id`))
		THEN 1 ELSE 0 END,
	`profit_cap_pct` = coalesce(json_extract(r.`value`, '$.profitCap.pct'), 2),
	`profit_cap_phases` = coalesce((SELECT group_concat(e.`value`, ',') FROM json_each(r.`value`, '$.profitCap.phases') AS e), 'phase1,phase2,funded'),
	`floating_risk_enabled` = CASE WHEN json_extract(r.`value`, '$.floatingRisk.enabled') = 1
		AND (json_extract(r.`value`, '$.floatingRisk.plans') = 'all' OR EXISTS (SELECT 1 FROM json_each(r.`value`, '$.floatingRisk.plans') AS e WHERE e.`value` = `plans`.`id`))
		THEN 1 ELSE 0 END,
	`floating_risk_pct` = coalesce(json_extract(r.`value`, '$.floatingRisk.pct'), 2),
	`floating_risk_phases` = coalesce((SELECT group_concat(e.`value`, ',') FROM json_each(r.`value`, '$.floatingRisk.phases') AS e), 'phase1,phase2,funded'),
	`floating_risk_action` = CASE WHEN json_extract(r.`value`, '$.floatingRisk.action') = 'fail' THEN 'fail' ELSE 'close' END
FROM (SELECT `value` FROM `site_settings` WHERE `key` = 'risk_rules' AND json_valid(`value`)) AS r;
--> statement-breakpoint
DELETE FROM `site_settings` WHERE `key` = 'risk_rules';
