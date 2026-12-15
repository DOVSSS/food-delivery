-- Restaurant section on the client home screen: FOOD (default for existing) | BEAUTY
ALTER TABLE "restaurant" ADD COLUMN "section" TEXT NOT NULL DEFAULT 'FOOD';

CREATE INDEX "restaurant_section_idx" ON "restaurant"("section");
