-- Firma electrónica de la nota de entrega (misma mecánica que la de la orden).
CREATE TABLE "notas_entrega_firmas" (
    "id" SERIAL NOT NULL,
    "nota_id" INTEGER NOT NULL,
    "rol" "RolFirmaOrden" NOT NULL,
    "certificado_titular" VARCHAR(200) NOT NULL,
    "certificado_emisor" VARCHAR(200) NOT NULL,
    "certificado_numero_serie" VARCHAR(100) NOT NULL,
    "hash_documento" VARCHAR(64) NOT NULL,
    "pdf" BYTEA NOT NULL,
    "firmado_por_id" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notas_entrega_firmas_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "enlaces_firma_nota" (
    "id" SERIAL NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "nota_id" INTEGER NOT NULL,
    "expira_en" TIMESTAMPTZ NOT NULL,
    "usado_en" TIMESTAMPTZ,
    "revocado_en" TIMESTAMPTZ,
    "intentos_fallidos" SMALLINT NOT NULL DEFAULT 0,
    "creado_por_id" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "enlaces_firma_nota_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "notas_entrega_firmas_nota_id_rol_key" ON "notas_entrega_firmas"("nota_id", "rol");
CREATE UNIQUE INDEX "enlaces_firma_nota_token_hash_key" ON "enlaces_firma_nota"("token_hash");
CREATE INDEX "enlaces_firma_nota_nota_id_idx" ON "enlaces_firma_nota"("nota_id");

ALTER TABLE "notas_entrega_firmas" ADD CONSTRAINT "notas_entrega_firmas_nota_id_fkey" FOREIGN KEY ("nota_id") REFERENCES "notas_entrega_orden"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "enlaces_firma_nota" ADD CONSTRAINT "enlaces_firma_nota_nota_id_fkey" FOREIGN KEY ("nota_id") REFERENCES "notas_entrega_orden"("id") ON DELETE CASCADE ON UPDATE CASCADE;
