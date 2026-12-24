-- CreateTable
CREATE TABLE "envios_correo" (
    "id" SERIAL NOT NULL,
    "tipo" VARCHAR(20) NOT NULL,
    "referencia_id" INTEGER NOT NULL,
    "documento" VARCHAR(255) NOT NULL,
    "destinatario" VARCHAR(150) NOT NULL,
    "enviado_por_id" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "envios_correo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "envios_correo_tipo_referencia_id_idx" ON "envios_correo"("tipo", "referencia_id");

