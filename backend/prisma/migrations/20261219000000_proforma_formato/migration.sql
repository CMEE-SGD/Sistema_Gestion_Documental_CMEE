-- Campos del formato de proforma AC1.1.F3-2 y sus ítems.
ALTER TABLE "proformas"
  ADD COLUMN "representante" VARCHAR(150),
  ADD COLUMN "direccion" VARCHAR(250),
  ADD COLUMN "ruc" VARCHAR(20),
  ADD COLUMN "telefono" VARCHAR(50),
  ADD COLUMN "fax" VARCHAR(50),
  ADD COLUMN "email" VARCHAR(150),
  ADD COLUMN "iva_porcentaje" DECIMAL(5,2),
  ADD COLUMN "subtotal" DECIMAL(12,2),
  ADD COLUMN "iva" DECIMAL(12,2),
  ADD COLUMN "firma_servicio_cliente" VARCHAR(150),
  ADD COLUMN "firma_jefe_sec" VARCHAR(150);

CREATE TABLE "proforma_items" (
  "id" SERIAL NOT NULL,
  "proforma_id" INTEGER NOT NULL,
  "orden" INTEGER NOT NULL,
  "cantidad" INTEGER NOT NULL,
  "descripcion" TEXT NOT NULL,
  "precio_unitario" DECIMAL(12,4) NOT NULL,
  CONSTRAINT "proforma_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "proforma_items_proforma_id_idx" ON "proforma_items"("proforma_id");

ALTER TABLE "proforma_items" ADD CONSTRAINT "proforma_items_proforma_id_fkey"
  FOREIGN KEY ("proforma_id") REFERENCES "proformas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
