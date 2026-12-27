// Aviso automático al cliente: sale cuando el Director aprueba el último equipo
// de la orden. Nunca detiene la aprobación: si no se puede enviar, se avisa a
// Servicio al Cliente.
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { personasServicioAlCliente } from '../common/helpers/servicio-al-cliente';
import { CorreoService, Mensaje } from './correo.service';

/** Tipo con el que queda en el historial de correos (uno por orden). */
export const AVISO_LISTO = 'AVISO_LISTO';

@Injectable()
export class AvisoCalibradoService {
  private readonly logger = new Logger(AvisoCalibradoService.name);
  /** Órdenes cuyo aviso está saliendo: el Director puede firmar muy seguido. */
  private readonly enCurso = new Set<number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly correo: CorreoService,
    private readonly notificaciones: NotificacionesService,
  ) {}

  /** Se llama con cada equipo que aprueba el Director. No lanza. */
  async alAprobar(equipoId: number): Promise<void> {
    try {
      const equipo = await this.prisma.equipoRecepcion.findUnique({
        where: { id: equipoId },
        select: { orden_trabajo_id: true },
      });
      const ordenId = equipo?.orden_trabajo_id;
      if (!ordenId || this.enCurso.has(ordenId)) return;
      this.enCurso.add(ordenId);
      try {
        await this.avisar(ordenId);
      } finally {
        this.enCurso.delete(ordenId);
      }
    } catch (e) {
      this.logger.error(`Aviso del equipo ${equipoId}: ${(e as Error).message}`);
    }
  }

  private async avisar(ordenId: number) {
    const orden = await this.prisma.ordenTrabajo.findUnique({
      where: { id: ordenId },
      select: {
        orden_trabajo_fisica: true,
        recibe_responsable_id: true,
        cliente: { select: { nombre: true, email: true, tipo: true } },
        equipos: {
          orderBy: { id: 'asc' },
          select: { estado: true, equipo_descripcion: true, codigo_serie: true },
        },
        proforma: {
          select: { numero: true, monto: true, _count: { select: { ordenes_trabajo: true } } },
        },
      },
    });
    if (!orden) return;
    const listos = orden.equipos.every(
      (e) => e.estado === 'LISTO_PARA_ENTREGA' || e.estado === 'FINALIZADO',
    );
    if (!listos) return;
    // Una sola vez, aunque la entrega se rechace y el Director vuelva a aprobar.
    const enviado = await this.prisma.envioCorreo.findFirst({
      where: { tipo: AVISO_LISTO, referencia_id: ordenId },
      select: { id: true },
    });
    if (enviado) return;

    const numero = orden.orden_trabajo_fisica;
    const para = orden.cliente?.email?.trim();
    try {
      if (!para) throw new Error('el cliente no tiene correo registrado.');
      await this.correo.enviar(this.mensaje(para, orden));
    } catch (e) {
      // No hay reenvío automático: sobra el "intente de nuevo".
      const motivo = (e as Error).message.replace(' Intente de nuevo en unos minutos.', '');
      await this.avisarFallo(ordenId, numero, orden.recibe_responsable_id, motivo);
      return;
    }
    await this.prisma.envioCorreo.create({
      data: {
        tipo: AVISO_LISTO,
        referencia_id: ordenId,
        documento: `Aviso de equipos calibrados (${numero})`,
        destinatario: para!,
      },
    });
  }

  private mensaje(
    para: string,
    orden: {
      orden_trabajo_fisica: string;
      cliente: { nombre: string; tipo: string | null };
      equipos: { equipo_descripcion: string; codigo_serie: string | null }[];
      proforma: { numero: string; monto: unknown; _count: { ordenes_trabajo: number } } | null;
    },
  ): Mensaje {
    const numero = orden.orden_trabajo_fisica;
    const equipos = orden.equipos
      .map((e) => `• ${e.equipo_descripcion}${e.codigo_serie ? ` (serie ${e.codigo_serie})` : ''}`)
      .join('\n');
    const { proforma } = orden;
    // El total solo se indica si la proforma es toda de esta orden.
    const valor =
      proforma && proforma._count.ordenes_trabajo === 1 && Number(proforma.monto) > 0
        ? ` de USD ${Number(proforma.monto).toFixed(2)}`
        : '';
    const segun = proforma ? `, según la proforma ${proforma.numero},` : '';
    const cobro =
      orden.cliente.tipo === 'MILITAR'
        ? ['Puede acercarse a Servicio al Cliente a retirar sus equipos y certificados.']
        : [
            `Puede proceder con el pago${valor}${segun} y presentar el comprobante en Servicio al Cliente para retirar sus equipos.`,
            'Los certificados originales se entregan una vez registrado el pago.',
          ];
    return {
      para,
      asunto: `Sus equipos ya están calibrados - Orden de trabajo ${numero}`,
      parrafos: [
        `Estimados ${orden.cliente.nombre}:`,
        `Le informamos que la calibración de los equipos de su orden de trabajo ${numero} ha concluido y cuenta con la aprobación de la Dirección:`,
        equipos,
        ...cobro,
        'Gracias por confiar en nosotros.',
      ],
    };
  }

  private async avisarFallo(
    ordenId: number,
    numero: string,
    receptorId: number | null,
    motivo: string,
  ) {
    const destinatarios = new Set(await personasServicioAlCliente(this.prisma));
    if (receptorId) destinatarios.add(receptorId);
    for (const personaId of destinatarios) {
      await this.notificaciones.crear(
        'recepcion_equipos',
        `No se envió al cliente el aviso de que la orden ${numero} está lista: ${motivo} Comuníqueselo por otro medio.`,
        personaId,
        ordenId,
      );
    }
  }
}
