// Made by tidesync-migrations. Don't edit.
export default {
  "journal": {
    "version": "7",
    "dialect": "sqlite",
    "entries": [
      {
        "idx": 0,
        "version": "6",
        "when": 1798504657293,
        "tag": "0000_regular_cloak",
        "breakpoints": true
      }
    ]
  },
  "migrations": {
    "m0000": "CREATE TABLE `merged` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`into` text NOT NULL,\n\t`quantity` integer NOT NULL\n);\n--> statement-breakpoint\nCREATE TABLE `parts` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`key` text NOT NULL,\n\t`name` text NOT NULL,\n\t`category` text NOT NULL,\n\t`value` text,\n\t`package` text,\n\t`quantity` integer NOT NULL,\n\t`notes` text,\n\t`drawing` text\n);\n--> statement-breakpoint\nCREATE UNIQUE INDEX `parts_key_unique` ON `parts` (`key`);"
  }
};
