ALTER TABLE `tickets` ADD `requested_amount_cents` integer;--> statement-breakpoint
UPDATE `tickets` SET `requested_amount_cents` = `amount_cents` WHERE `type` = 'withdrawal' AND `requested_amount_cents` IS NULL;
