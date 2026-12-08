ALTER TABLE `sale_items` ADD `list_price` real;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `price_flag` text;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `price_origin` text;--> statement-breakpoint
ALTER TABLE `shifts` ADD `price_changed_sales` integer;--> statement-breakpoint
ALTER TABLE `summary_shift_cache` ADD `price_changed_sales` integer;
