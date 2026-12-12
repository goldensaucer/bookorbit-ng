CREATE TABLE "discovery_dismissals" (
	"user_id" integer NOT NULL,
	"work_id" varchar(32) NOT NULL,
	"title" varchar(1000) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discovery_dismissals_user_id_work_id_pk" PRIMARY KEY("user_id","work_id")
);
--> statement-breakpoint
CREATE TABLE "discovery_shelf_entries" (
	"user_id" integer NOT NULL,
	"source" varchar(20) NOT NULL,
	"external_id" varchar(64) NOT NULL,
	"shelf" varchar(10) NOT NULL,
	"title" varchar(1000) NOT NULL,
	"author" varchar(500),
	"rating" real,
	"finished_on" date,
	CONSTRAINT "discovery_shelf_entries_user_id_source_external_id_pk" PRIMARY KEY("user_id","source","external_id"),
	CONSTRAINT "discovery_shelf_entries_shelf_chk" CHECK ("discovery_shelf_entries"."shelf" in ('read', 'want'))
);
--> statement-breakpoint
CREATE TABLE "discovery_similar_lists" (
	"work_id" varchar(32) PRIMARY KEY NOT NULL,
	"items" jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discovery_user_state" (
	"user_id" integer PRIMARY KEY NOT NULL,
	"last_refreshed_at" timestamp with time zone,
	"last_outcome" varchar(10),
	CONSTRAINT "discovery_user_state_outcome_chk" CHECK ("discovery_user_state"."last_outcome" is null or "discovery_user_state"."last_outcome" in ('ok', 'blocked', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "discovery_work_lookups" (
	"lookup_key" varchar(700) PRIMARY KEY NOT NULL,
	"work_id" varchar(32),
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "discovery_dismissals" ADD CONSTRAINT "discovery_dismissals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_shelf_entries" ADD CONSTRAINT "discovery_shelf_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_user_state" ADD CONSTRAINT "discovery_user_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "discovery_shelf_entries_user_shelf_idx" ON "discovery_shelf_entries" USING btree ("user_id","shelf");