CREATE TABLE "magazine_issue_suggestions" (
	"id" serial PRIMARY KEY NOT NULL,
	"book_id" integer NOT NULL,
	"printed" jsonb NOT NULL,
	"issue" jsonb,
	"read_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "magazine_issue_suggestions_book_id_unique" UNIQUE("book_id")
);
--> statement-breakpoint
ALTER TABLE "bulk_runs" DROP CONSTRAINT "bulk_runs_kind_chk";--> statement-breakpoint
ALTER TABLE "magazine_issue_suggestions" ADD CONSTRAINT "magazine_issue_suggestions_book_id_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magazine_issue_suggestions" ADD CONSTRAINT "magazine_issue_suggestions_read_by_users_id_fk" FOREIGN KEY ("read_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_runs" ADD CONSTRAINT "bulk_runs_kind_chk" CHECK ("bulk_runs"."kind" in ('book-refresh-metadata', 'book-re-extract-cover', 'book-embed-audio-cover', 'author-refresh-metadata', 'book-move', 'book-read-aloud', 'book-story-guide', 'magazine-issue-covers'));