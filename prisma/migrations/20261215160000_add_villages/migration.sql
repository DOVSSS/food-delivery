-- Сёла Урус-Мартановского района: цена доставки между сёлами и раздача заказов курьерам своего села
CREATE TABLE "villages" (
    "id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "is_city" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "villages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "villages_name_key" ON "villages"("name");

CREATE TABLE "village_routes" (
    "id" TEXT NOT NULL,
    "village_a_id" TEXT NOT NULL,
    "village_b_id" TEXT NOT NULL,
    "fee" INTEGER NOT NULL,

    CONSTRAINT "village_routes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "village_routes_village_a_id_village_b_id_key" ON "village_routes"("village_a_id", "village_b_id");

ALTER TABLE "village_routes" ADD CONSTRAINT "village_routes_village_a_id_fkey" FOREIGN KEY ("village_a_id") REFERENCES "villages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "village_routes" ADD CONSTRAINT "village_routes_village_b_id_fkey" FOREIGN KEY ("village_b_id") REFERENCES "villages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "users" ADD COLUMN "village_id" TEXT;
CREATE INDEX "users_village_id_idx" ON "users"("village_id");
ALTER TABLE "users" ADD CONSTRAINT "users_village_id_fkey" FOREIGN KEY ("village_id") REFERENCES "villages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "restaurant" ADD COLUMN "village_id" TEXT;
CREATE INDEX "restaurant_village_id_idx" ON "restaurant"("village_id");
ALTER TABLE "restaurant" ADD CONSTRAINT "restaurant_village_id_fkey" FOREIGN KEY ("village_id") REFERENCES "villages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "orders" ADD COLUMN "customer_village_id" TEXT;
ALTER TABLE "orders" ADD COLUMN "dispatch_village_id" TEXT;
ALTER TABLE "orders" ADD COLUMN "dispatch_expires_at" TIMESTAMP(3);
ALTER TABLE "orders" ADD COLUMN "dispatch_escalated" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "orders_dispatch_village_id_dispatch_escalated_idx" ON "orders"("dispatch_village_id", "dispatch_escalated");

ALTER TABLE "settings" ADD COLUMN "intra_village_fee" INTEGER NOT NULL DEFAULT 200;

INSERT INTO "villages" ("id", "name", "is_city", "sort_order") VALUES
    ('urus-martan', 'Урус-Мартан', true, 0),
    ('alkhazurovo', 'Алхазурово', false, 1),
    ('alkhan-yurt', 'Алхан-Юрт', false, 2),
    ('gekhi', 'Гехи', false, 3),
    ('gekhi-chu', 'Гехи-Чу', false, 4),
    ('goy-chu', 'Гой-Чу', false, 5),
    ('goyskoye', 'Гойское', false, 6),
    ('goyty', 'Гойты', false, 7),
    ('martan-chu', 'Мартан-Чу', false, 8),
    ('roshni-chu', 'Рошни-Чу', false, 9),
    ('starye-atagi', 'Старые Атаги', false, 10),
    ('tangi-chu', 'Танги-Чу', false, 11),
    ('shalazhi', 'Шалажи', false, 12)
ON CONFLICT ("name") DO NOTHING;
