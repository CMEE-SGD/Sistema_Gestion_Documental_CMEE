-- CreateEnum
CREATE TYPE "FormaIngresoOrden" AS ENUM ('DIRECTO', 'COURIER');

-- CreateEnum
CREATE TYPE "TipoRequerimientoCalibracion" AS ENUM ('GENERAL', 'ESPECIFICO');

-- AlterTable
ALTER TABLE "equipos_recepcion" ADD COLUMN     "tipo_requerimiento" "TipoRequerimientoCalibracion";

-- AlterTable
ALTER TABLE "ordenes_trabajo" ADD COLUMN     "firma_cliente_ci" VARCHAR(20),
ADD COLUMN     "firma_cliente_nombre" VARCHAR(150),
ADD COLUMN     "firma_cmee_ci" VARCHAR(20),
ADD COLUMN     "firma_cmee_nombre" VARCHAR(150),
ADD COLUMN     "forma_ingreso" "FormaIngresoOrden",
ADD COLUMN     "ingreso_empresa" VARCHAR(150),
ADD COLUMN     "ingreso_guia" VARCHAR(100),
ADD COLUMN     "tiempo_entrega_estimado" VARCHAR(100);

