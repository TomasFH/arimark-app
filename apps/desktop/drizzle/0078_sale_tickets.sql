ALTER TABLE `sale_items` ADD `scale_source` text;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `ticket_no` integer;--> statement-breakpoint
ALTER TABLE `sales` ADD `tickets_json` text;
