CREATE TABLE `shift_cash_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`shift_id` text NOT NULL,
	`store_id` text NOT NULL,
	`amount` real NOT NULL,
	`notes` text,
	`created_by` text NOT NULL,
	`created_by_name` text,
	`created_at` text NOT NULL,
	`voided_at` text,
	`voided_by_name` text,
	`voided_reason` text
);
--> statement-breakpoint
CREATE INDEX `idx_shift_cash_deliveries_shift` ON `shift_cash_deliveries` (`shift_id`,`created_at`);
