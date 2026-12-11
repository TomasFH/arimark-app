CREATE TABLE `talon_controls` (
	`shift_id` text PRIMARY KEY NOT NULL,
	`store_id` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`entries_json` text DEFAULT '[]' NOT NULL,
	`summary_json` text,
	`started_by` text NOT NULL,
	`started_by_name` text,
	`started_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`synced_at` text
);
