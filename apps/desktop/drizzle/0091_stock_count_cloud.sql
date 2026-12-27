ALTER TABLE `stock_count_items` ADD `catalog_product_id` text;
--> statement-breakpoint
ALTER TABLE `stock_count_items` ADD `counted_at` text;
--> statement-breakpoint
ALTER TABLE `stock_counts` ADD `synced_at` text;
--> statement-breakpoint
ALTER TABLE `stock_counts` ADD `cloud_stamp` text;
--> statement-breakpoint
UPDATE `stock_counts` SET `synced_at` = 'before-cloud';
