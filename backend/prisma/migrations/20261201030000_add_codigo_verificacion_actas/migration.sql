-- Código de verificación pública (QR del sello) en las actas de inventario.
-- Las actas ya existentes reciben un código aleatorio antes de exigirlo.
ALTER TABLE "actas_entrega_inventario" ADD COLUMN "codigo_verificacion" VARCHAR(40);
ALTER TABLE "prestamos_bien" ADD COLUMN "codigo_verificacion" VARCHAR(40);

UPDATE "actas_entrega_inventario" SET "codigo_verificacion" = substr(replace(gen_random_uuid()::text, '-', ''), 1, 20);
UPDATE "prestamos_bien" SET "codigo_verificacion" = substr(replace(gen_random_uuid()::text, '-', ''), 1, 20);

ALTER TABLE "actas_entrega_inventario" ALTER COLUMN "codigo_verificacion" SET NOT NULL;
ALTER TABLE "prestamos_bien" ALTER COLUMN "codigo_verificacion" SET NOT NULL;

CREATE UNIQUE INDEX "actas_entrega_inventario_codigo_verificacion_key" ON "actas_entrega_inventario"("codigo_verificacion");
CREATE UNIQUE INDEX "prestamos_bien_codigo_verificacion_key" ON "prestamos_bien"("codigo_verificacion");
