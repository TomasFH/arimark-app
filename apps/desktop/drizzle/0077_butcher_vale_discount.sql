ALTER TABLE `stores` ADD `butcher_vale_min_amount` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `butcher_vale_percent_above` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `butcher_vale_percent_below` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `discount_rules_updated_at` text;--> statement-breakpoint
ALTER TABLE `stores` ADD `discount_rules_pending` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `stores` SET `discount_rules_updated_at` = (SELECT max(`created_at`) FROM `cash_discount_audits` WHERE `cash_discount_audits`.`store_id` = `stores`.`id`);--> statement-breakpoint
UPDATE `stores` SET `discount_rules_pending` = 1 WHERE `synced_at` IS NULL;--> statement-breakpoint
ALTER TABLE `cash_discount_audits` ADD `kind` text DEFAULT 'cash' NOT NULL;--> statement-breakpoint
ALTER TABLE `cash_discount_audits` ADD `previous_percent_below` integer;--> statement-breakpoint
ALTER TABLE `cash_discount_audits` ADD `next_percent_below` integer;--> statement-breakpoint
ALTER TABLE `employee_vales` ADD `discount_percent` integer;--> statement-breakpoint
ALTER TABLE `employee_vales` ADD `discount_amount` integer;
