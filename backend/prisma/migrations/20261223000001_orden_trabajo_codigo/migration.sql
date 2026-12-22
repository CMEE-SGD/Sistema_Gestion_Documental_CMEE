-- Código público de verificación de las órdenes (QR del sello de quien recibe).
ALTER TABLE "ordenes_trabajo" ADD COLUMN "codigo_verificacion" VARCHAR(40);
UPDATE "ordenes_trabajo" SET "codigo_verificacion" = md5(random()::text || clock_timestamp()::text || "id"::text);
ALTER TABLE "ordenes_trabajo" ALTER COLUMN "codigo_verificacion" SET NOT NULL;
CREATE UNIQUE INDEX "ordenes_trabajo_codigo_verificacion_key" ON "ordenes_trabajo"("codigo_verificacion");
