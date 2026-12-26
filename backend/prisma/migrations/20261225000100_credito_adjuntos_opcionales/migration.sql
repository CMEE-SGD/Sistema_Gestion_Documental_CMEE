-- El pago pendiente a 30 días pedido al entregar no lleva adjuntos (RF-07 solo
-- los exige para 60 días o más).
ALTER TABLE "solicitudes_credito"
  ALTER COLUMN "solicitud_ruta" DROP NOT NULL,
  ALTER COLUMN "solicitud_nombre" DROP NOT NULL,
  ALTER COLUMN "orden_compra_ruta" DROP NOT NULL,
  ALTER COLUMN "orden_compra_nombre" DROP NOT NULL;
