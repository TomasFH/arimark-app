ALTER TABLE `salary_payments` ADD `expense_id` text;
--> statement-breakpoint
ALTER TABLE `salary_payments` ADD `voided_at` text;
--> statement-breakpoint
ALTER TABLE `salary_payments` ADD `voided_by` text;
--> statement-breakpoint
ALTER TABLE `salary_payments` ADD `voided_by_name` text;
--> statement-breakpoint
ALTER TABLE `salary_payments` ADD `void_reason` text;
--> statement-breakpoint
UPDATE `salary_payments` SET `expense_id` = (
  SELECT `e`.`id` FROM `expenses` `e`
  WHERE `e`.`shift_id` = `salary_payments`.`shift_id`
    AND `e`.`created_at` = `salary_payments`.`paid_at`
    AND `e`.`concept` LIKE 'Salario:%'
  LIMIT 1
);
--> statement-breakpoint
DROP INDEX IF EXISTS `idx_salary_payments_employee_week`;
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_salary_payments_employee_week` ON `salary_payments` (`employee_id`,`week_start`) WHERE `voided_at` IS NULL;
