-- CreateEnum
CREATE TYPE "EstadoActa" AS ENUM ('PENDIENTE_AUTORIZACION', 'PENDIENTE_ENTREGA', 'PENDIENTE_RECEPCION', 'ENTREGADA', 'ANULADA');

-- CreateEnum
CREATE TYPE "RolFirmaActa" AS ENUM ('AUTORIZA', 'ENTREGA', 'RECIBE');

-- AlterTable
ALTER TABLE "movimientos_inventario" ADD COLUMN     "acta_id" INTEGER;

-- CreateTable
CREATE TABLE "actas_entrega_inventario" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "estado" "EstadoActa" NOT NULL DEFAULT 'PENDIENTE_AUTORIZACION',
    "motivo" "MotivoMovimiento" NOT NULL,
    "destino" VARCHAR(200) NOT NULL,
    "autoriza_id" INTEGER NOT NULL,
    "entrega_id" INTEGER NOT NULL,
    "recibe_id" INTEGER NOT NULL,
    "creada_por_id" INTEGER,
    "pdf" BYTEA,
    "fecha_entrega" TIMESTAMPTZ,
    "anulada_motivo" TEXT,
    "anulada_en" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "actas_entrega_inventario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "actas_entrega_detalle" (
    "id" SERIAL NOT NULL,
    "acta_id" INTEGER NOT NULL,
    "producto_id" INTEGER NOT NULL,
    "cantidad" DECIMAL(12,3) NOT NULL,

    CONSTRAINT "actas_entrega_detalle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "actas_entrega_firmas" (
    "id" SERIAL NOT NULL,
    "acta_id" INTEGER NOT NULL,
    "rol" "RolFirmaActa" NOT NULL,
    "persona_id" INTEGER NOT NULL,
    "titular_certificado" VARCHAR(200) NOT NULL,
    "emisor" VARCHAR(200) NOT NULL,
    "numero_serie" VARCHAR(100) NOT NULL,
    "titular_coincide" BOOLEAN NOT NULL,
    "hash_pdf" VARCHAR(64) NOT NULL,
    "firmado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "actas_entrega_firmas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "actas_entrega_inventario_codigo_key" ON "actas_entrega_inventario"("codigo");

-- CreateIndex
CREATE INDEX "actas_entrega_inventario_estado_idx" ON "actas_entrega_inventario"("estado");

-- CreateIndex
CREATE UNIQUE INDEX "actas_entrega_detalle_acta_id_producto_id_key" ON "actas_entrega_detalle"("acta_id", "producto_id");

-- CreateIndex
CREATE UNIQUE INDEX "actas_entrega_firmas_acta_id_rol_key" ON "actas_entrega_firmas"("acta_id", "rol");

-- AddForeignKey
ALTER TABLE "movimientos_inventario" ADD CONSTRAINT "movimientos_inventario_acta_id_fkey" FOREIGN KEY ("acta_id") REFERENCES "actas_entrega_inventario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actas_entrega_inventario" ADD CONSTRAINT "actas_entrega_inventario_autoriza_id_fkey" FOREIGN KEY ("autoriza_id") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actas_entrega_inventario" ADD CONSTRAINT "actas_entrega_inventario_entrega_id_fkey" FOREIGN KEY ("entrega_id") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actas_entrega_inventario" ADD CONSTRAINT "actas_entrega_inventario_recibe_id_fkey" FOREIGN KEY ("recibe_id") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actas_entrega_inventario" ADD CONSTRAINT "actas_entrega_inventario_creada_por_id_fkey" FOREIGN KEY ("creada_por_id") REFERENCES "persona"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actas_entrega_detalle" ADD CONSTRAINT "actas_entrega_detalle_acta_id_fkey" FOREIGN KEY ("acta_id") REFERENCES "actas_entrega_inventario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actas_entrega_detalle" ADD CONSTRAINT "actas_entrega_detalle_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "productos_inventario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actas_entrega_firmas" ADD CONSTRAINT "actas_entrega_firmas_acta_id_fkey" FOREIGN KEY ("acta_id") REFERENCES "actas_entrega_inventario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actas_entrega_firmas" ADD CONSTRAINT "actas_entrega_firmas_persona_id_fkey" FOREIGN KEY ("persona_id") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

