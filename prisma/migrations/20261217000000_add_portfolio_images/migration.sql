-- Gallery images per project (additive; existing rows get an empty list).
ALTER TABLE "Portfolio" ADD COLUMN "images" JSONB NOT NULL DEFAULT '[]';
