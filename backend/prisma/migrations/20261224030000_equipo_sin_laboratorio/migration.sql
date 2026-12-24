-- RF-24: la orden se registra sin laboratorio; lo asigna el Jefe de Departamento Técnico.
ALTER TABLE "equipos_recepcion" ALTER COLUMN "laboratorio_id" DROP NOT NULL;
