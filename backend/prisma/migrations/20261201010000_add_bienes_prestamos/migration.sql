-- CreateEnum
CREATE TYPE "EstadoBien" AS ENUM ('EN_BODEGA', 'RESERVADO', 'PRESTADO', 'EN_REVISION', 'RETENIDO', 'DE_BAJA');

-- CreateEnum
CREATE TYPE "EstadoPrestamo" AS ENUM ('PENDIENTE_AUTORIZACION', 'PENDIENTE_ENTREGA', 'PENDIENTE_RECEPCION', 'PRESTADO', 'EN_REVISION', 'RETENIDO', 'CERRADO', 'ANULADO');

-- CreateEnum
CREATE TYPE "DictamenBien" AS ENUM ('BUENAS_CONDICIONES', 'CON_NOVEDADES', 'DANADO', 'INCOMPLETO');

-- CreateEnum
CREATE TYPE "ResolucionInforme" AS ENUM ('PENDIENTE', 'ACEPTADO', 'RECHAZADO');

-- CreateTable
CREATE TABLE "bienes_inventario" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(50) NOT NULL,
    "nombre" VARCHAR(200) NOT NULL,
    "descripcion" TEXT NOT NULL,
    "marca" VARCHAR(100) NOT NULL,
    "modelo" VARCHAR(100) NOT NULL,
    "numero_serie" VARCHAR(100) NOT NULL,
    "ubicacion" VARCHAR(150) NOT NULL,
    "estado" "EstadoBien" NOT NULL DEFAULT 'EN_BODEGA',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "bienes_inventario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prestamos_bien" (
    "id" SERIAL NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "bien_id" INTEGER NOT NULL,
    "estado" "EstadoPrestamo" NOT NULL DEFAULT 'PENDIENTE_AUTORIZACION',
    "destino" VARCHAR(200) NOT NULL,
    "condicion_entrega" TEXT NOT NULL,
    "autoriza_id" INTEGER NOT NULL,
    "entrega_id" INTEGER NOT NULL,
    "recibe_id" INTEGER NOT NULL,
    "pdf" BYTEA,
    "fecha_entrega" TIMESTAMPTZ,
    "fecha_devolucion" TIMESTAMPTZ,
    "observacion_devolucion" TEXT,
    "tecnico_id" INTEGER,
    "fecha_cierre" TIMESTAMPTZ,
    "motivo_cierre" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "prestamos_bien_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prestamos_bien_firmas" (
    "id" SERIAL NOT NULL,
    "prestamo_id" INTEGER NOT NULL,
    "rol" "RolFirmaActa" NOT NULL,
    "persona_id" INTEGER NOT NULL,
    "titular_certificado" VARCHAR(200) NOT NULL,
    "emisor" VARCHAR(200) NOT NULL,
    "numero_serie" VARCHAR(100) NOT NULL,
    "titular_coincide" BOOLEAN NOT NULL,
    "hash_pdf" VARCHAR(64) NOT NULL,
    "firmado_en" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prestamos_bien_firmas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "informes_bien" (
    "id" SERIAL NOT NULL,
    "prestamo_id" INTEGER NOT NULL,
    "tecnico_id" INTEGER NOT NULL,
    "dictamen" "DictamenBien" NOT NULL,
    "estado_fisico" TEXT NOT NULL,
    "funcionamiento" TEXT NOT NULL,
    "accesorios_completos" BOOLEAN NOT NULL,
    "serie_coincide" BOOLEAN NOT NULL,
    "observaciones" TEXT NOT NULL,
    "pdf" BYTEA NOT NULL,
    "titular_certificado" VARCHAR(200) NOT NULL,
    "titular_coincide" BOOLEAN NOT NULL,
    "resolucion" "ResolucionInforme" NOT NULL DEFAULT 'PENDIENTE',
    "resuelto_por_id" INTEGER,
    "resuelto_en" TIMESTAMPTZ,
    "comentario" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "informes_bien_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bienes_inventario_codigo_key" ON "bienes_inventario"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "prestamos_bien_codigo_key" ON "prestamos_bien"("codigo");

-- CreateIndex
CREATE INDEX "prestamos_bien_bien_id_idx" ON "prestamos_bien"("bien_id");

-- CreateIndex
CREATE INDEX "prestamos_bien_estado_idx" ON "prestamos_bien"("estado");

-- CreateIndex
CREATE UNIQUE INDEX "prestamos_bien_firmas_prestamo_id_rol_key" ON "prestamos_bien_firmas"("prestamo_id", "rol");

-- CreateIndex
CREATE INDEX "informes_bien_prestamo_id_idx" ON "informes_bien"("prestamo_id");

-- AddForeignKey
ALTER TABLE "prestamos_bien" ADD CONSTRAINT "prestamos_bien_bien_id_fkey" FOREIGN KEY ("bien_id") REFERENCES "bienes_inventario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prestamos_bien" ADD CONSTRAINT "prestamos_bien_autoriza_id_fkey" FOREIGN KEY ("autoriza_id") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prestamos_bien" ADD CONSTRAINT "prestamos_bien_entrega_id_fkey" FOREIGN KEY ("entrega_id") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prestamos_bien" ADD CONSTRAINT "prestamos_bien_recibe_id_fkey" FOREIGN KEY ("recibe_id") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prestamos_bien" ADD CONSTRAINT "prestamos_bien_tecnico_id_fkey" FOREIGN KEY ("tecnico_id") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prestamos_bien_firmas" ADD CONSTRAINT "prestamos_bien_firmas_prestamo_id_fkey" FOREIGN KEY ("prestamo_id") REFERENCES "prestamos_bien"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prestamos_bien_firmas" ADD CONSTRAINT "prestamos_bien_firmas_persona_id_fkey" FOREIGN KEY ("persona_id") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "informes_bien" ADD CONSTRAINT "informes_bien_prestamo_id_fkey" FOREIGN KEY ("prestamo_id") REFERENCES "prestamos_bien"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "informes_bien" ADD CONSTRAINT "informes_bien_tecnico_id_fkey" FOREIGN KEY ("tecnico_id") REFERENCES "persona"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "informes_bien" ADD CONSTRAINT "informes_bien_resuelto_por_id_fkey" FOREIGN KEY ("resuelto_por_id") REFERENCES "persona"("id") ON DELETE SET NULL ON UPDATE CASCADE;

