-- RF-21: proforma adicional enlazada a su orden y factura que agrupa órdenes.
ALTER TABLE "proformas" ADD COLUMN "orden_original_id" INTEGER;
ALTER TABLE "proformas" ADD CONSTRAINT "proformas_orden_original_id_fkey"
  FOREIGN KEY ("orden_original_id") REFERENCES "ordenes_trabajo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "proformas_orden_original_id_idx" ON "proformas"("orden_original_id");

CREATE TABLE "factura_ordenes_extra" (
  "id" SERIAL NOT NULL,
  "factura_id" INTEGER NOT NULL,
  "orden_id" INTEGER NOT NULL,
  "monto" DECIMAL(12,2) NOT NULL,
  CONSTRAINT "factura_ordenes_extra_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "factura_ordenes_extra_factura_id_orden_id_key" ON "factura_ordenes_extra"("factura_id", "orden_id");
CREATE INDEX "factura_ordenes_extra_orden_id_idx" ON "factura_ordenes_extra"("orden_id");
ALTER TABLE "factura_ordenes_extra" ADD CONSTRAINT "factura_ordenes_extra_factura_id_fkey"
  FOREIGN KEY ("factura_id") REFERENCES "facturas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "factura_ordenes_extra" ADD CONSTRAINT "factura_ordenes_extra_orden_id_fkey"
  FOREIGN KEY ("orden_id") REFERENCES "ordenes_trabajo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
