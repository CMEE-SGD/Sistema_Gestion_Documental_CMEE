-- Documentos firmados a mano: el escaneado hace las veces de la firma electrónica.
CREATE TABLE "documentos_firmados_fisicos" (
    "id" SERIAL NOT NULL,
    "tipo" VARCHAR(10) NOT NULL,
    "referencia_id" INTEGER NOT NULL,
    "contenido" BYTEA NOT NULL,
    "mime" VARCHAR(30) NOT NULL,
    "nombre_original" VARCHAR(255) NOT NULL,
    "registrado_por_id" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documentos_firmados_fisicos_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "documentos_firmados_fisicos_tipo_referencia_id_key" ON "documentos_firmados_fisicos"("tipo", "referencia_id");
