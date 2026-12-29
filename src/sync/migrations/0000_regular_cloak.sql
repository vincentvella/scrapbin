CREATE TABLE `merged` (
	`id` text PRIMARY KEY NOT NULL,
	`into` text NOT NULL,
	`quantity` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `parts` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`value` text,
	`package` text,
	`quantity` integer NOT NULL,
	`notes` text,
	`drawing` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `parts_key_unique` ON `parts` (`key`);