-- CreateTable
CREATE TABLE "fotos_equipo" (
    "id" SERIAL NOT NULL,
    "equipo_id" INTEGER,
    "archivo" VARCHAR(100) NOT NULL,
    "nombre_original" VARCHAR(255) NOT NULL,
    "subido_por_id" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fotos_equipo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fotos_equipo_equipo_id_idx" ON "fotos_equipo"("equipo_id");

-- AddForeignKey
ALTER TABLE "fotos_equipo" ADD CONSTRAINT "fotos_equipo_equipo_id_fkey" FOREIGN KEY ("equipo_id") REFERENCES "equipos_recepcion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

