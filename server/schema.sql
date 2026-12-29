CREATE TABLE `documents` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`name` text NOT NULL,
	`digest` text NOT NULL,
	`created` integer NOT NULL,
	`bytes` integer NOT NULL,
	`count` integer NOT NULL,
	`passages` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `own_digest` ON `documents` (`owner`,`digest`);--> statement-breakpoint
CREATE TABLE `turns` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`chat` text NOT NULL,
	`created` integer NOT NULL,
	`question` text NOT NULL,
	`answer` text NOT NULL,
	`sources` text NOT NULL,
	`scope` text NOT NULL,
	`mode` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `own_chat` ON `turns` (`owner`,`chat`,`created`);