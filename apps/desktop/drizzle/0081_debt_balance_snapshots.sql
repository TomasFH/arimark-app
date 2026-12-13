CREATE TABLE `debt_balance_snapshots` (
	`kind` text NOT NULL,
	`entity_id` text NOT NULL,
	`store_id` text NOT NULL,
	`balance` real NOT NULL,
	`confirmed_at` text NOT NULL,
	PRIMARY KEY(`kind`, `entity_id`, `store_id`)
);
--> statement-breakpoint
CREATE TABLE `provider_debt_event_remote_deletes` (
	`event_id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL
);
