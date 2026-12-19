-- Firma electrónica de proformas (servicio al cliente y jefe del SEC y REM).
CREATE TYPE "RolFirmaProforma" AS ENUM ('SERVICIO_CLIENTE', 'JEFE_SEC');

CREATE TABLE "proforma_firmas" (
  "id" SERIAL NOT NULL,
  "proforma_id" INTEGER NOT NULL,
  "rol" "RolFirmaProforma" NOT NULL,
  "certificado_titular" VARCHAR(200) NOT NULL,
  "certificado_emisor" VARCHAR(200) NOT NULL,
  "certificado_numero_serie" VARCHAR(100) NOT NULL,
  "hash_documento" VARCHAR(64) NOT NULL,
  "pdf" BYTEA NOT NULL,
  "firmado_por_id" INTEGER,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "proforma_firmas_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "proforma_firmas_proforma_id_rol_key" ON "proforma_firmas"("proforma_id", "rol");

ALTER TABLE "proforma_firmas" ADD CONSTRAINT "proforma_firmas_proforma_id_fkey"
  FOREIGN KEY ("proforma_id") REFERENCES "proformas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
