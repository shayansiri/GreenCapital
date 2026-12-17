CREATE TABLE `cluster_leases` (
	`name` text PRIMARY KEY NOT NULL,
	`node_id` text NOT NULL,
	`node_url` text NOT NULL,
	`term` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`acquired_at` integer NOT NULL
);
