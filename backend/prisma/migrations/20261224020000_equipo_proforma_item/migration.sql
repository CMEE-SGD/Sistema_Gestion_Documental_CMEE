-- RF-01: qué ítem de la proforma es cada equipo recibido. Se guarda su posición
-- (no su id) porque al editar la proforma los ítems se vuelven a crear.
ALTER TABLE "equipos_recepcion" ADD COLUMN "proforma_item" INTEGER;
