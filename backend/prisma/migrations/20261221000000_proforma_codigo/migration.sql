-- Código público de verificación de las proformas (QR del sello de firma).
ALTER TABLE "proformas" ADD COLUMN "codigo_verificacion" VARCHAR(40);
UPDATE "proformas" SET "codigo_verificacion" = md5(random()::text || clock_timestamp()::text || "id"::text);
ALTER TABLE "proformas" ALTER COLUMN "codigo_verificacion" SET NOT NULL;
CREATE UNIQUE INDEX "proformas_codigo_verificacion_key" ON "proformas"("codigo_verificacion");
