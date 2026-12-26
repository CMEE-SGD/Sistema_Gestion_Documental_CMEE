// Solicitudes de crédito (RF-07 a RF-10): se registran con la solicitud escrita
// y la orden de compra del cliente, y solo el Director las aprueba o rechaza.
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { decodificarNombreArchivo } from '../common/helpers/encoding';
import {
  CrearSolicitudCreditoDto,
  ResolverSolicitudCreditoDto,
} from './dto/solicitud-credito.dto';
import { RecepcionEquiposService } from '../recepcion-equipos/recepcion-equipos.service';

const EXTENSIONES = ['.pdf', '.jpg', '.jpeg', '.png'];

export interface UsuarioCredito {
  id: number;
  isGod?: boolean;
  persona_id?: number;
  puesto?: string;
}

export type ArchivosCredito = {
  solicitud?: Express.Multer.File[];
  orden_compra?: Express.Multer.File[];
};

@Injectable()
export class CreditosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificaciones: NotificacionesService,
    private readonly recepcion: RecepcionEquiposService,
  ) {}

  private async datosUsuario(usuario: UsuarioCredito) {
    const u = await this.prisma.usuario.findUnique({
      where: { id: usuario.id },
      select: {
        persona: {
          select: {
            id: true,
            nombre: true,
            apellidos: true,
            puestos: { where: { activo: true }, select: { puesto: { select: { nombre: true } } } },
          },
        },
      },
    });
    const p = u?.persona;
    // "Director…", no "Subdirector". El administrador del sistema también puede,
    // como en las demás autorizaciones del Director.
    const esDirector =
      usuario.isGod === true ||
      !!p?.puestos.some((x) => /^director\b/i.test(x.puesto.nombre.trim()));
    return {
      personaId: p?.id ?? null,
      nombre: p ? `${p.nombre} ${p.apellidos}`.trim() : null,
      esDirector,
    };
  }

  private async directores() {
    const puestos = await this.prisma.personaPuesto.findMany({
      where: { activo: true, puesto: { nombre: { startsWith: 'director', mode: 'insensitive' } } },
      select: { persona_id: true },
    });
    return [...new Set(puestos.map((p) => p.persona_id))];
  }

  /** Puede ver las solicitudes quien tenga acceso financiero o sea Director. */
  async listar(usuario: UsuarioCredito) {
    const { esDirector } = await this.datosUsuario(usuario);
    const tieneFinanciero =
      (await this.prisma.usuario.count({
        where: {
          id: usuario.id,
          grupos: { some: { aplicaciones: { some: { nivel: { gte: 1 }, aplicacion: { nombre: 'Gestion Financiera' } } } } },
        },
      })) > 0;
    if (!esDirector && !tieneFinanciero) {
      throw new ForbiddenException('No tiene acceso a las solicitudes de crédito.');
    }
    const solicitudes = await this.prisma.solicitudCredito.findMany({
      orderBy: { id: 'desc' },
      include: {
        orden: {
          select: {
            id: true,
            orden_trabajo_fisica: true,
            monto_sin_iva: true,
            condicion_pago: true,
            cliente: { select: { nombre: true } },
            // El Director ve el valor de la orden antes de aprobar.
            proforma: {
              select: {
                numero: true,
                monto: true,
                subtotal: true,
                iva: true,
                iva_porcentaje: true,
                items: {
                  orderBy: { orden: 'asc' },
                  select: { id: true, cantidad: true, descripcion: true, precio_unitario: true },
                },
                _count: { select: { ordenes_trabajo: true } },
              },
            },
          },
        },
      },
    });
    return { puede_aprobar: esDirector, solicitudes };
  }

  private guardar(file: Express.Multer.File, prefijo: string) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const dir = path.join(process.cwd(), 'uploads', 'financiero', 'creditos');
    fs.mkdirSync(dir, { recursive: true });
    const nombre = `${prefijo}-${Date.now()}${ext}`;
    fs.writeFileSync(path.join(dir, nombre), file.buffer);
    return {
      ruta: `/uploads/financiero/creditos/${nombre}`,
      original: decodificarNombreArchivo(file.originalname),
    };
  }

  /** Puesto "Responsable Servicio al Cliente": quien vuelve a ver un rechazo. */
  private async servicioAlCliente() {
    const puestos = await this.prisma.personaPuesto.findMany({
      where: {
        activo: true,
        puesto: { nombre: { contains: 'servicio al cliente', mode: 'insensitive' } },
      },
      select: { persona_id: true },
    });
    return puestos.map((p) => p.persona_id);
  }

  /** Pago pendiente pedido al entregar la orden (cualquier plazo). */
  async solicitarParaEntrega(
    dto: CrearSolicitudCreditoDto,
    archivos: ArchivosCredito,
    usuario: UsuarioCredito,
  ) {
    await this.recepcion.validarEntregaACredito(dto.orden_trabajo_id, usuario);
    return this.crear(dto, archivos, usuario, true);
  }

  async crear(
    dto: CrearSolicitudCreditoDto,
    archivos: ArchivosCredito,
    usuario: UsuarioCredito,
    alEntregar = false,
  ) {
    const solicitud = archivos?.solicitud?.[0];
    const ordenCompra = archivos?.orden_compra?.[0];
    // RF-07: la carta y la orden de compra se exigen en plazos mayores a 30 días.
    const sinAdjuntos = alEntregar && dto.plazo_dias <= 30;
    if (!sinAdjuntos && (!solicitud || !ordenCompra)) {
      throw new BadRequestException('Adjunte la solicitud escrita y la orden de compra del cliente.');
    }
    for (const f of [solicitud, ordenCompra].filter(Boolean)) {
      if (!EXTENSIONES.includes(path.extname(f.originalname || '').toLowerCase())) {
        throw new BadRequestException('Los adjuntos deben ser PDF o imagen (JPG, PNG).');
      }
    }
    const orden = await this.prisma.ordenTrabajo.findUnique({
      where: { id: dto.orden_trabajo_id },
      select: {
        id: true,
        orden_trabajo_fisica: true,
        solicitudes_credito: { where: { estado: 'PENDIENTE' }, select: { id: true } },
      },
    });
    if (!orden) throw new NotFoundException('Orden de trabajo no encontrada.');
    if (orden.solicitudes_credito.length) {
      throw new BadRequestException('Esa orden ya tiene una solicitud esperando respuesta del Director.');
    }

    const quien = await this.datosUsuario(usuario);
    const s = solicitud ? this.guardar(solicitud, `solicitud-ot${orden.id}`) : null;
    const oc = ordenCompra ? this.guardar(ordenCompra, `oc-ot${orden.id}`) : null;
    const creada = await this.prisma.solicitudCredito.create({
      data: {
        orden_id: orden.id,
        plazo_dias: dto.plazo_dias,
        al_entregar: alEntregar,
        solicitud_ruta: s?.ruta ?? null,
        solicitud_nombre: s?.original ?? null,
        orden_compra_ruta: oc?.ruta ?? null,
        orden_compra_nombre: oc?.original ?? null,
        orden_compra_numero: dto.orden_compra_numero?.trim() || null,
        solicitado_por_id: quien.personaId,
        solicitado_por_nombre: quien.nombre,
      },
    });

    for (const personaId of await this.directores()) {
      await this.notificaciones.crear(
        'credito_solicitud',
        `Pago pendiente a ${dto.plazo_dias} días por autorizar en la orden ${orden.orden_trabajo_fisica}. Apruebe o rechace en Créditos.${alEntregar ? ' Al aprobar, la orden se entrega con pago pendiente.' : ''}`,
        personaId,
        orden.id,
      );
    }
    return creada;
  }

  async resolver(id: number, dto: ResolverSolicitudCreditoDto, usuario: UsuarioCredito) {
    const quien = await this.datosUsuario(usuario);
    if (!quien.esDirector) {
      throw new ForbiddenException('Solo el Director puede aprobar o rechazar un crédito.');
    }
    const observacion = dto.observacion?.trim() || null;
    if (dto.decision === 'RECHAZADA' && !observacion) {
      throw new BadRequestException('Indique por qué se rechaza la solicitud.');
    }
    // Condicionado a PENDIENTE: dos respuestas simultáneas no se pisan.
    const { count } = await this.prisma.solicitudCredito.updateMany({
      where: { id, estado: 'PENDIENTE' },
      data: {
        estado: dto.decision,
        observacion,
        resuelto_por_id: quien.personaId,
        resuelto_por_nombre: quien.nombre ?? 'Administrador del sistema',
        resuelto_en: new Date(),
      },
    });
    if (!count) throw new BadRequestException('La solicitud no existe o ya fue respondida.');

    const solicitud = await this.prisma.solicitudCredito.findUniqueOrThrow({
      where: { id },
      include: {
        orden: { select: { orden_trabajo_fisica: true, condicion_pago: true } },
      },
    });

    // Pedida al entregar: aprobada, la orden pasa a finalizada con pago pendiente.
    const esDeEntrega = solicitud.al_entregar && solicitud.orden.condicion_pago == null;
    let entrega = '';
    if (esDeEntrega && dto.decision === 'APROBADA') {
      try {
        await this.recepcion.entregarAutorizada(
          solicitud.orden_id,
          solicitud.plazo_dias,
          solicitud.solicitado_por_id,
        );
        entrega = 'La orden quedó entregada con pago pendiente.';
      } catch (e) {
        entrega = `La orden no se pudo entregar sola: ${(e as Error).message}`;
      }
    }

    // Rechazado al entregar: la orden vuelve a Servicio al Cliente para que
    // cambie la forma de pago.
    const rechazoDeEntrega = esDeEntrega && dto.decision === 'RECHAZADA';
    if (rechazoDeEntrega) {
      entrega = `Motivo: ${observacion}. Cambie el método de pago para entregar la orden.`;
    }
    const destinatarios = new Set<number>(rechazoDeEntrega ? await this.servicioAlCliente() : []);
    if (solicitud.solicitado_por_id) destinatarios.add(solicitud.solicitado_por_id);
    for (const personaId of destinatarios) {
      await this.notificaciones.crear(
        // Quien entrega no tiene el módulo financiero: se le lleva a Recepción.
        esDeEntrega ? 'recepcion_equipos' : 'credito_resuelto',
        `El pago pendiente a ${solicitud.plazo_dias} días de la orden ${solicitud.orden.orden_trabajo_fisica} fue ${dto.decision === 'APROBADA' ? 'aprobado' : 'rechazado'} por el Director. ${entrega}`.trim(),
        personaId,
        solicitud.orden_id,
      );
    }
    return { ...solicitud, entrega };
  }
}
