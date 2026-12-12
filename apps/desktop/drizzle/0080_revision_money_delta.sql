ALTER TABLE `shift_revisions` ADD `money_delta_json` text;--> statement-breakpoint
CREATE TABLE `revision_week_pulls` (
	`store_id` text NOT NULL,
	`week_start_iso` text NOT NULL,
	`pulled_at` text NOT NULL,
	PRIMARY KEY(`store_id`, `week_start_iso`),
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
