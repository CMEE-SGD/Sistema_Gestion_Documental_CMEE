-- Marca las solicitudes hechas al entregar la orden (antes se deducía del monto
-- sin IVA, que ya no se pide con pago pendiente).
ALTER TABLE "solicitudes_credito" ADD COLUMN "al_entregar" BOOLEAN NOT NULL DEFAULT false;
