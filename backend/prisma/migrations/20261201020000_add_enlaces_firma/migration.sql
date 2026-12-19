-- AlterTable
ALTER TABLE "actas_entrega_firmas" ADD COLUMN     "por_enlace" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "prestamos_bien_firmas" ADD COLUMN     "por_enlace" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "enlaces_firma_inventario" (
    "id" SERIAL NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "acta_id" INTEGER,
    "prestamo_id" INTEGER,
    "rol" "RolFirmaActa" NOT NULL,
    "persona_id" INTEGER NOT NULL,
    "expira_en" TIMESTAMPTZ NOT NULL,
    "usado_en" TIMESTAMPTZ,
    "revocado_en" TIMESTAMPTZ,
    "intentos_fallidos" SMALLINT NOT NULL DEFAULT 0,
    "creado_por_id" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enlaces_firma_inventario_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "enlaces_firma_inventario_token_hash_key" ON "enlaces_firma_inventario"("token_hash");

-- CreateIndex
CREATE INDEX "enlaces_firma_inventario_acta_id_idx" ON "enlaces_firma_inventario"("acta_id");

-- CreateIndex
CREATE INDEX "enlaces_firma_inventario_prestamo_id_idx" ON "enlaces_firma_inventario"("prestamo_id");

-- AddForeignKey
ALTER TABLE "enlaces_firma_inventario" ADD CONSTRAINT "enlaces_firma_inventario_acta_id_fkey" FOREIGN KEY ("acta_id") REFERENCES "actas_entrega_inventario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enlaces_firma_inventario" ADD CONSTRAINT "enlaces_firma_inventario_prestamo_id_fkey" FOREIGN KEY ("prestamo_id") REFERENCES "prestamos_bien"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enlaces_firma_inventario" ADD CONSTRAINT "enlaces_firma_inventario_persona_id_fkey" FOREIGN KEY ("persona_id") REFERENCES "persona"("id") ON DELETE CASCADE ON UPDATE CASCADE;

