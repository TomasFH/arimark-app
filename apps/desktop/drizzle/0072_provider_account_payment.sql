ALTER TABLE `sale_payments` ADD `provider_id` text;--> statement-breakpoint
ALTER TABLE `provider_debt_events` ADD `sale_id` text;--> statement-breakpoint
ALTER TABLE `shifts` ADD `provider_account_total` real;--> statement-breakpoint
ALTER TABLE `summary_shift_cache` ADD `provider_account_total` real;
