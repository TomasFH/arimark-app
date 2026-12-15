ALTER TABLE `cebo_entries` ADD `bones_kg` real DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `products` SET `name` = 'Sebo y huesos' WHERE `id` = '00000000-0000-4000-8000-0000000005eb';
--> statement-breakpoint
CREATE TABLE `cebo_week_pulls` (
	`store_id` text NOT NULL REFERENCES `stores`(`id`),
	`week_start_iso` text NOT NULL,
	`pulled_at` text NOT NULL,
	PRIMARY KEY (`store_id`, `week_start_iso`)
);
