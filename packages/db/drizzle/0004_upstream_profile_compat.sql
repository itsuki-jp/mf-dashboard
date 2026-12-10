CREATE TABLE `bank_forecast_dismissals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`direction` text NOT NULL,
	`recurring_identity` text NOT NULL,
	`dismissed_through_date` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_forecast_dismissals_candidate_idx` ON `bank_forecast_dismissals` (`account_id`,`direction`,`recurring_identity`);--> statement-breakpoint
CREATE INDEX `bank_forecast_dismissals_account_id_idx` ON `bank_forecast_dismissals` (`account_id`);--> statement-breakpoint
CREATE TABLE `bank_forecast_manual_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`group_id` text NOT NULL,
	`account_id` integer NOT NULL,
	`date` text NOT NULL,
	`amount` integer NOT NULL,
	`direction` text NOT NULL,
	`description` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `groups`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `bank_forecast_manual_events_group_account_date_idx` ON `bank_forecast_manual_events` (`group_id`,`account_id`,`date`);--> statement-breakpoint
CREATE TABLE `cash_flow_periods` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`profile_id` text NOT NULL,
	`month` text NOT NULL,
	`period_start` text NOT NULL,
	`period_end` text NOT NULL,
	`transaction_count` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `money_forward_profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cash_flow_periods_month_idx` ON `cash_flow_periods` (`profile_id`,`month`);--> statement-breakpoint
ALTER TABLE `account_statuses` ADD `scheduled_withdrawal_amount` integer;--> statement-breakpoint
ALTER TABLE `account_statuses` ADD `scheduled_withdrawal_confirmed` integer DEFAULT false NOT NULL;