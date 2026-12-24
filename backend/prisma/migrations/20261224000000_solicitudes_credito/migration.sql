-- CreateEnum
CREATE TYPE "EstadoSolicitudCredito" AS ENUM ('PENDIENTE', 'APROBADA', 'RECHAZADA');

-- CreateTable
CREATE TABLE "solicitudes_credito" (
    "id" SERIAL NOT NULL,
    "orden_id" INTEGER NOT NULL,
    "plazo_dias" INTEGER NOT NULL,
    "estado" "EstadoSolicitudCredito" NOT NULL DEFAULT 'PENDIENTE',
    "solicitud_ruta" VARCHAR(500) NOT NULL,
    "solicitud_nombre" VARCHAR(255) NOT NULL,
    "orden_compra_ruta" VARCHAR(500) NOT NULL,
    "orden_compra_nombre" VARCHAR(255) NOT NULL,
    "orden_compra_numero" VARCHAR(100),
    "solicitado_por_id" INTEGER,
    "solicitado_por_nombre" VARCHAR(200),
    "resuelto_por_id" INTEGER,
    "resuelto_por_nombre" VARCHAR(200),
    "resuelto_en" TIMESTAMPTZ,
    "observacion" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "solicitudes_credito_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "solicitudes_credito_orden_id_idx" ON "solicitudes_credito"("orden_id");
-- Solo una solicitud esperando respuesta por orden.
CREATE UNIQUE INDEX "solicitudes_credito_pendiente_key" ON "solicitudes_credito"("orden_id") WHERE "estado" = 'PENDIENTE';

ALTER TABLE "solicitudes_credito" ADD CONSTRAINT "solicitudes_credito_orden_id_fkey" FOREIGN KEY ("orden_id") REFERENCES "ordenes_trabajo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
