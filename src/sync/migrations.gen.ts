// Made by `bun run sync:schema` from schema.ts. Don't edit.
export default {
  "journal": {
    "version": "7",
    "dialect": "sqlite",
    "entries": [
      {
        "idx": 0,
        "version": "6",
        "when": 1798491104552,
        "tag": "0000_lying_senator_kelly",
        "breakpoints": true
      }
    ]
  },
  "migrations": {
    "m0000": "CREATE TABLE `cursor` (\n\t`id` integer PRIMARY KEY NOT NULL,\n\t`seq` integer NOT NULL\n);\n--> statement-breakpoint\nCREATE TABLE `log` (\n\t`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`id` text NOT NULL,\n\t`change` text NOT NULL\n);\n--> statement-breakpoint\nCREATE UNIQUE INDEX `log_id_unique` ON `log` (`id`);--> statement-breakpoint\nCREATE TABLE `parts` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`name` text NOT NULL,\n\t`quantity` integer NOT NULL\n);\n--> statement-breakpoint\nCREATE TABLE `pending` (\n\t`order` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`id` text NOT NULL,\n\t`change` text NOT NULL\n);\n--> statement-breakpoint\nCREATE UNIQUE INDEX `pending_id_unique` ON `pending` (`id`);"
  }
};
