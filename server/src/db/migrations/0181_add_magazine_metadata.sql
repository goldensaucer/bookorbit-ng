CREATE TABLE "magazine_metadata" (
	"id" serial PRIMARY KEY NOT NULL,
	"book_id" integer NOT NULL,
	"issue_date" date,
	"issue_date_precision" varchar(10),
	"issue_number" varchar(20),
	"issue_volume" varchar(20),
	"issue_kind" varchar(20) DEFAULT 'regular' NOT NULL,
	"issue_label" varchar(255),
	"source" varchar(20) DEFAULT 'path' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "magazine_metadata_book_id_unique" UNIQUE("book_id"),
	CONSTRAINT "magazine_metadata_issue_date_precision_chk" CHECK ("magazine_metadata"."issue_date_precision" is null or "magazine_metadata"."issue_date_precision" in ('year', 'season', 'quarter', 'month', 'week', 'day')),
	CONSTRAINT "magazine_metadata_issue_kind_chk" CHECK ("magazine_metadata"."issue_kind" in ('regular', 'special', 'annual', 'compilation', 'supplement')),
	CONSTRAINT "magazine_metadata_source_chk" CHECK ("magazine_metadata"."source" in ('path', 'embedded', 'manual'))
);
--> statement-breakpoint
ALTER TABLE "libraries" ADD COLUMN "content_type" varchar(20) DEFAULT 'books' NOT NULL;--> statement-breakpoint
ALTER TABLE "magazine_metadata" ADD CONSTRAINT "magazine_metadata_book_id_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "magazine_metadata_issue_date_idx" ON "magazine_metadata" USING btree ("issue_date");--> statement-breakpoint
ALTER TABLE "libraries" ADD CONSTRAINT "libraries_content_type_chk" CHECK ("libraries"."content_type" in ('books', 'magazines'));