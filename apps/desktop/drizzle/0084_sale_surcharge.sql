ALTER TABLE `sales` ADD `surcharge_amount` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `sales` ADD `surcharge_percent` integer DEFAULT 0 NOT NULL;
