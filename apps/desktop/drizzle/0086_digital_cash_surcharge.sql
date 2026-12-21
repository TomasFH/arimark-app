ALTER TABLE `stores` ADD `digital_cash_surcharge_percent` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `expenses` ADD `surcharge_percent` integer;
--> statement-breakpoint
ALTER TABLE `expenses` ADD `surcharge_amount` integer;
