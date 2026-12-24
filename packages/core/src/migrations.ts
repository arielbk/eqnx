export const migrationJournal = {
  entries: [
    {
      when: 1779991399241,
      tag: "0000_romantic_blizzard",
      breakpoints: true,
    },
    {
      when: 1779999700000,
      tag: "0001_task_project_root",
      breakpoints: false,
    },
    {
      when: 1780019700000,
      tag: "0002_session_model",
      breakpoints: false,
    },
    {
      when: 1780099700000,
      tag: "0003_task_slug",
      breakpoints: true,
    },
    {
      when: 1780119700000,
      tag: "0004_task_archive",
      breakpoints: false,
    },
    {
      when: 1780139700000,
      tag: "0005_task_description",
      breakpoints: false,
    },
    {
      when: 1780159700000,
      tag: "0006_task_doc_description",
      breakpoints: false,
    },
    {
      when: 1780179700000,
      tag: "0007_session_parent_attribution",
      breakpoints: true,
    },
    {
      when: 1780199700000,
      tag: "0008_session_title",
      breakpoints: false,
    },
    {
      when: 1780219700000,
      tag: "0009_task_doc_title",
      breakpoints: false,
    },
    {
      when: 1780239700000,
      tag: "0010_session_context_tokens",
      breakpoints: true,
    },
    {
      when: 1780259700000,
      tag: "0011_task_pin",
      breakpoints: false,
    },
    {
      when: 1780279700000,
      tag: "0012_projects",
      breakpoints: true,
    },
    {
      when: 1783688000000,
      tag: "0013_row_sync_metadata",
      breakpoints: true,
    },
    {
      when: 1787300000000,
      tag: "0014_session_git_context",
      breakpoints: false,
    },
    {
      when: 1790500000000,
      tag: "0015_session_origin_machine",
      breakpoints: true,
    },
    {
      when: 1790600000000,
      tag: "0016_task_archive_suggestion_dismissal",
      breakpoints: false,
    },
    {
      when: 1798200000000,
      tag: "0017_task_field_times",
      breakpoints: true,
    },
    {
      when: 1798200100000,
      tag: "0018_doc_sync",
      breakpoints: true,
    },
  ],
} as const;

export const migrationSqlByTag: Record<string, string> = {
  "0000_romantic_blizzard":
    "CREATE TABLE `sessions` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`transcript_path` text NOT NULL,\n\t`tool` text NOT NULL,\n\t`task_id` text,\n\t`created_at` text NOT NULL,\n\t`input_tokens` integer DEFAULT 0 NOT NULL,\n\t`output_tokens` integer DEFAULT 0 NOT NULL,\n\t`cache_creation_input_tokens` integer DEFAULT 0 NOT NULL,\n\t`cache_read_input_tokens` integer DEFAULT 0 NOT NULL,\n\t`total_tokens` integer DEFAULT 0 NOT NULL,\n\tFOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE set null\n);\n--> statement-breakpoint\nCREATE TABLE `task_docs` (\n\t`task_id` text NOT NULL,\n\t`path` text NOT NULL,\n\t`created_at` text NOT NULL,\n\tPRIMARY KEY(`task_id`, `path`),\n\tFOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade\n);\n--> statement-breakpoint\nCREATE TABLE `tasks` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`title` text NOT NULL,\n\t`created_at` text NOT NULL\n);\n",
  "0001_task_project_root":
    "ALTER TABLE `tasks` ADD `project_root` text DEFAULT '' NOT NULL;\n",
  "0002_session_model": "ALTER TABLE `sessions` ADD `model` text;\n",
  // The slug column lands nullable so existing rows survive the ALTER; the store
  // backfills slugs immediately after migrations run, then the unique index
  // guards uniqueness for backfilled and freshly created tasks alike.
  "0003_task_slug":
    "ALTER TABLE `tasks` ADD `slug` text;\n--> statement-breakpoint\nCREATE UNIQUE INDEX `tasks_slug_unique` ON `tasks` (`slug`);\n",
  "0004_task_archive": "ALTER TABLE `tasks` ADD `archived_at` text;\n",
  "0005_task_description": "ALTER TABLE `tasks` ADD `description` text;\n",
  "0006_task_doc_description":
    "ALTER TABLE `task_docs` ADD `description` text;\n",
  "0007_session_parent_attribution":
    "ALTER TABLE `sessions` ADD `parent_session_id` text REFERENCES `sessions`(`id`) ON DELETE set null;\n--> statement-breakpoint\nALTER TABLE `sessions` ADD `origin` text DEFAULT 'root' NOT NULL;\n--> statement-breakpoint\nALTER TABLE `sessions` ADD `subagent_type` text;\n--> statement-breakpoint\nALTER TABLE `sessions` ADD `agent_id` text;\n",
  "0008_session_title": "ALTER TABLE `sessions` ADD `title` text;\n",
  "0009_task_doc_title": "ALTER TABLE `task_docs` ADD `title` text;\n",
  "0010_session_context_tokens":
    "ALTER TABLE `sessions` ADD `context_tokens_used` integer;\n--> statement-breakpoint\nALTER TABLE `sessions` ADD `context_tokens_limit` integer;\n",
  "0011_task_pin": "ALTER TABLE `tasks` ADD `pinned_at` text;\n",
  "0012_projects":
    "CREATE TABLE `projects` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`slug` text NOT NULL,\n\t`remote_url` text,\n\t`root_commit` text,\n\t`created_at` text NOT NULL,\n\t`updated_at` text NOT NULL\n);\n--> statement-breakpoint\nCREATE UNIQUE INDEX `projects_slug_unique` ON `projects` (`slug`);\n--> statement-breakpoint\nCREATE INDEX `projects_remote_url_index` ON `projects` (`remote_url`);\n--> statement-breakpoint\nCREATE INDEX `projects_root_commit_index` ON `projects` (`root_commit`);\n--> statement-breakpoint\nCREATE TABLE `project_roots` (\n\t`root_path` text PRIMARY KEY NOT NULL,\n\t`project_id` text NOT NULL,\n\t`created_at` text NOT NULL,\n\tFOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade\n);\n--> statement-breakpoint\nALTER TABLE `tasks` ADD `project_id` text REFERENCES `projects`(`id`) ON DELETE restrict;\n",
  "0013_row_sync_metadata":
    "CREATE TABLE `sync_meta` (`key` text PRIMARY KEY NOT NULL, `value` text NOT NULL);\n--> statement-breakpoint\nALTER TABLE `tasks` ADD `updated_at` text DEFAULT '' NOT NULL;\n--> statement-breakpoint\nALTER TABLE `tasks` ADD `machine_id` text DEFAULT '' NOT NULL;\n--> statement-breakpoint\nALTER TABLE `sessions` ADD `updated_at` text DEFAULT '' NOT NULL;\n--> statement-breakpoint\nALTER TABLE `sessions` ADD `machine_id` text DEFAULT '' NOT NULL;\n--> statement-breakpoint\nUPDATE `tasks` SET `updated_at` = `created_at`;\n--> statement-breakpoint\nUPDATE `sessions` SET `updated_at` = `created_at`;\n",
  "0014_session_git_context":
    "ALTER TABLE `sessions` ADD `git_branch` text;\n--> statement-breakpoint\nALTER TABLE `sessions` ADD `git_worktree_label` text;\n--> statement-breakpoint\nALTER TABLE `sessions` ADD `git_worktree_path` text;\n",
  // `machine_id` is the row's last writer (sync's tiebreak), so a re-bind on
  // another machine moves it. The origin is set once at creation and never
  // rewritten. Existing rows take their current last writer — the best guess
  // there is; a still-blank `machine_id` stays NULL and reads fall back.
  "0015_session_origin_machine":
    "ALTER TABLE `sessions` ADD `origin_machine_id` text;\n--> statement-breakpoint\nUPDATE `sessions` SET `origin_machine_id` = NULLIF(`machine_id`, '');\n",
  // When the user last dismissed the board's "looks done — archive?" offer.
  // Machine-local: it never enters the sync payload, so a dismissal neither
  // moves the row's last-write-wins clock nor travels to other machines.
  "0016_task_archive_suggestion_dismissal":
    "ALTER TABLE `tasks` ADD `archive_suggestion_dismissed_at` text;\n",
  // When each mergeable task field last changed, as a JSON object. Every
  // existing field takes the row's own time, so nothing already stored looks
  // newer or older than it did before.
  "0017_task_field_times":
    "ALTER TABLE `tasks` ADD `field_updated_at` text DEFAULT '{}' NOT NULL;\n--> statement-breakpoint\nUPDATE `tasks` SET `field_updated_at` = json_object('title', `updated_at`, 'description', `updated_at`, 'archivedAt', `updated_at`, 'pinnedAt', `updated_at`, 'project', `updated_at`);\n",
  // What each doc looked like at the last cloud revision this machine saw. The
  // old docs cursor came from a different endpoint and means nothing now.
  "0018_doc_sync":
    "CREATE TABLE `doc_sync` (\n\t`task_id` text NOT NULL,\n\t`path` text NOT NULL,\n\t`revision` integer NOT NULL,\n\t`content_hash` text,\n\t`stamp` text,\n\t`title` text,\n\t`description` text,\n\t`removed` integer DEFAULT 0 NOT NULL,\n\t`sent_hash` text,\n\t`conflict_path` text,\n\t`resend` integer DEFAULT 0 NOT NULL,\n\t`refused_base` integer,\n\tPRIMARY KEY(`task_id`, `path`)\n);\n--> statement-breakpoint\nDELETE FROM `sync_meta` WHERE `key` = 'sync_docs_cursor';\n",
};
