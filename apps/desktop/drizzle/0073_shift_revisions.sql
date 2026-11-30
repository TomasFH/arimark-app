CREATE TABLE `shift_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`shift_id` text NOT NULL,
	`store_id` text NOT NULL,
	`kind` text NOT NULL,
	`reason` text NOT NULL,
	`before_text` text,
	`after_text` text,
	`ref_id` text,
	`created_by` text NOT NULL,
	`created_by_name` text,
	`created_at` text NOT NULL,
	`synced_at` text
);
--> statement-breakpoint
CREATE INDEX `idx_shift_revisions_shift` ON `shift_revisions` (`shift_id`,`created_at`);
--> statement-breakpoint
ALTER TABLE `expenses` ADD `voided_at` text;--> statement-breakpoint
ALTER TABLE `expenses` ADD `voided_by` text;--> statement-breakpoint
ALTER TABLE `expenses` ADD `voided_by_name` text;--> statement-breakpoint
ALTER TABLE `expenses` ADD `voided_reason` text;
