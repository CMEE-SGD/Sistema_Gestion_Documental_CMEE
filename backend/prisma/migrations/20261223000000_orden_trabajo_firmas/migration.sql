-- CreateEnum
CREATE TYPE "RolFirmaOrden" AS ENUM ('CMEE', 'CLIENTE');

-- CreateTable
CREATE TABLE "orden_trabajo_firmas" (
    "id" SERIAL NOT NULL,
    "orden_id" INTEGER NOT NULL,
    "rol" "RolFirmaOrden" NOT NULL,
    "certificado_titular" VARCHAR(200) NOT NULL,
    "certificado_emisor" VARCHAR(200) NOT NULL,
    "certificado_numero_serie" VARCHAR(100) NOT NULL,
    "hash_documento" VARCHAR(64) NOT NULL,
    "pdf" BYTEA NOT NULL,
    "firmado_por_id" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "orden_trabajo_firmas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enlaces_firma_orden" (
    "id" SERIAL NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "orden_id" INTEGER NOT NULL,
    "expira_en" TIMESTAMPTZ NOT NULL,
    "usado_en" TIMESTAMPTZ,
    "revocado_en" TIMESTAMPTZ,
    "intentos_fallidos" SMALLINT NOT NULL DEFAULT 0,
    "creado_por_id" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "enlaces_firma_orden_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "orden_trabajo_firmas_orden_id_rol_key" ON "orden_trabajo_firmas"("orden_id", "rol");
CREATE UNIQUE INDEX "enlaces_firma_orden_token_hash_key" ON "enlaces_firma_orden"("token_hash");
CREATE INDEX "enlaces_firma_orden_orden_id_idx" ON "enlaces_firma_orden"("orden_id");

ALTER TABLE "orden_trabajo_firmas" ADD CONSTRAINT "orden_trabajo_firmas_orden_id_fkey" FOREIGN KEY ("orden_id") REFERENCES "ordenes_trabajo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "enlaces_firma_orden" ADD CONSTRAINT "enlaces_firma_orden_orden_id_fkey" FOREIGN KEY ("orden_id") REFERENCES "ordenes_trabajo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
