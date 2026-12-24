// RF-01: la factura puede salir a nombre de otra persona, pero los equipos que
// cobra deben ser los de su orden de trabajo.
import { BadRequestException } from '@nestjs/common';

export function validarEquiposDeLaOrden(
  orden: { orden_trabajo_fisica: string; equipos: { id: number }[] },
  lineas: { concepto: string; cantidad: number; equipo_recepcion_id?: number }[],
) {
  const deLaOrden = new Set(orden.equipos.map((e) => e.id));
  const cobrados = new Set<number>();
  for (const linea of lineas) {
    const equipo = linea.equipo_recepcion_id;
    if (equipo == null) {
      throw new BadRequestException(
        `"${linea.concepto}": en la factura de una orden cada línea debe ser un equipo de la orden ${orden.orden_trabajo_fisica}.`,
      );
    }
    if (!deLaOrden.has(equipo)) {
      throw new BadRequestException(
        `"${linea.concepto}" es un equipo que no está en la orden ${orden.orden_trabajo_fisica}.`,
      );
    }
    if (cobrados.has(equipo) || linea.cantidad !== 1) {
      throw new BadRequestException(
        `"${linea.concepto}": cada equipo de la orden va una sola vez en la factura y con cantidad 1.`,
      );
    }
    cobrados.add(equipo);
  }
}
