-- Splits text into groups of three letters, so an index can find a word in the middle of it
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateIndex
CREATE INDEX "events_title_venue_city_idx" ON "events" USING GIN ("title" gin_trgm_ops, "venue" gin_trgm_ops, "city" gin_trgm_ops);
