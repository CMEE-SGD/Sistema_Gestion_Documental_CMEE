-- RF-13: la proforma detalla cada equipo y sus puntos de calibración.
-- Las columnas admiten nulos por las proformas emitidas antes.
ALTER TABLE "proforma_items"
  ADD COLUMN "marca" VARCHAR(100),
  ADD COLUMN "modelo" VARCHAR(100),
  ADD COLUMN "rango" VARCHAR(150),
  ADD COLUMN "puntos_calibracion" TEXT,
  ADD COLUMN "puntos_por_defecto" BOOLEAN NOT NULL DEFAULT false;
