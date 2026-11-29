ALTER TABLE `merchandise_intakes` ADD `original_json` text;--> statement-breakpoint
ALTER TABLE `merchandise_intakes` ADD `revised_at` text;--> statement-breakpoint
ALTER TABLE `merchandise_intakes` ADD `revised_by` text;--> statement-breakpoint
ALTER TABLE `merchandise_intakes` ADD `revised_by_name` text;--> statement-breakpoint
ALTER TABLE `merchandise_intakes` ADD `revision_reason` text;--> statement-breakpoint
ALTER TABLE `merchandise_intakes` ADD `voided` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `provider_debt_events` ADD `corrects_intake_id` text;
