ALTER TABLE `stores` ADD `cash_margin` integer;
--> statement-breakpoint
ALTER TABLE `stores` ADD `cash_margin_updated_at` text;
--> statement-breakpoint
ALTER TABLE `stores` ADD `cash_margin_updated_by` text;
--> statement-breakpoint
ALTER TABLE `stores` ADD `cash_margin_pending` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `shifts` ADD `cash_margin` integer;
