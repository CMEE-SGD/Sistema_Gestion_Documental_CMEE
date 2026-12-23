// Qué documento se envía en cada caso y con qué condiciones. El destinatario es
// siempre el correo registrado del cliente.
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { readFile } from 'fs/promises';
import { join, resolve } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { FirmaOrdenService } from '../recepcion-equipos/firma-orden.service';
import { Adjunto, CorreoService, Mensaje } from './correo.service';

export const TIPOS_ENVIO = ['PROFORMA', 'ORDEN', 'FIRMA_ORDEN', 'CERTIFICADO', 'FACTURA'] as const;
export type TipoEnvio = (typeof TIPOS_ENVIO)[number];

const CLIENTE = { select: { nombre: true, email: true } };

/** Las facturas guardan "/uploads/…"; los certificados, la ruta del archivo en disco. */
async function leerSubido(ruta: string, nombre: string): Promise<Adjunto> {
  const completa = /^\/?uploads[\\/]/.test(ruta)
    ? join(process.cwd(), ruta.replace(/^\//, ''))
    : resolve(process.cwd(), ruta);
  try {
    return { nombre, contenido: await readFile(completa) };
  } catch {
    throw new NotFoundException('El archivo ya no está disponible en el servidor.');
  }
}

@Injectable()
export class EnviosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly correo: CorreoService,
    private readonly firmas: FirmaOrdenService,
  ) {}

  historial(tipo: TipoEnvio, referencia_id: number) {
    return this.prisma.envioCorreo.findMany({
      where: { tipo, referencia_id },
      orderBy: { id: 'desc' },
      take: 20,
      select: { id: true, documento: true, destinatario: true, createdAt: true },
    });
  }

  /** Comprueba la cuenta enviándose un mensaje a sí misma. */
  async prueba() {
    const { remitente } = this.correo.estado();
    await this.correo.enviar({
      para: remitente ?? '',
      asunto: 'Prueba de envío de la plataforma',
      parrafos: ['Si recibe este mensaje, el envío de correos está bien configurado.'],
    });
    return { destinatario: remitente };
  }

  private destinatario(cliente: { nombre: string; email: string | null }) {
    if (!cliente.email) {
      throw new BadRequestException(
        `El cliente ${cliente.nombre} no tiene correo registrado. Complételo en su ficha.`,
      );
    }
    return cliente.email;
  }

  private async enviarYRegistrar(
    tipo: TipoEnvio,
    referencia_id: number,
    documento: string,
    mensaje: Mensaje,
    enviado_por_id: number | null,
  ) {
    await this.correo.enviar(mensaje);
    return this.prisma.envioCorreo.create({
      data: { tipo, referencia_id, documento, destinatario: mensaje.para, enviado_por_id },
      select: { documento: true, destinatario: true, createdAt: true },
    });
  }

  async proforma(id: number, personaId: number | null) {
    const p = await this.prisma.proforma.findUnique({
      where: { id },
      select: {
        numero: true,
        cliente: CLIENTE,
        firmas: { orderBy: { id: 'desc' }, select: { rol: true, pdf: true } },
      },
    });
    if (!p) throw new NotFoundException('Proforma no encontrada');
    const roles = new Set(p.firmas.map((f) => f.rol));
    if (!roles.has('SERVICIO_CLIENTE') || !roles.has('JEFE_SEC')) {
      throw new BadRequestException(
        'La proforma se envía cuando la firman Servicio al Cliente y el Jefe de SEC.',
      );
    }
    const documento = `Proforma ${p.numero}`;
    return this.enviarYRegistrar(
      'PROFORMA',
      id,
      documento,
      {
        para: this.destinatario(p.cliente),
        asunto: `${documento} - Centro de Metrología del Ejército`,
        parrafos: [`Estimados ${p.cliente.nombre}:`, `Adjuntamos la proforma ${p.numero}, firmada.`],
        adjuntos: [{ nombre: `${p.numero}.pdf`, contenido: Buffer.from(p.firmas[0].pdf) }],
      },
      personaId,
    );
  }

  /**
   * Con las dos firmas, envía la orden firmada. Con solo la del CMEE, envía el
   * enlace para que el cliente firme (RF-05).
   */
  async orden(id: number, personaId: number | null) {
    const o = await this.prisma.ordenTrabajo.findUnique({
      where: { id },
      select: {
        orden_trabajo_fisica: true,
        cliente: CLIENTE,
        firma_cliente_nombre: true,
        firmas: { select: { rol: true } },
      },
    });
    if (!o) throw new NotFoundException('Orden de trabajo no encontrada');
    const numero = o.orden_trabajo_fisica;
    const para = this.destinatario(o.cliente);
    const roles = new Set(o.firmas.map((f) => f.rol));

    if (roles.has('CLIENTE')) {
      const documento = `Orden de trabajo ${numero}`;
      return this.enviarYRegistrar(
        'ORDEN',
        id,
        documento,
        {
          para,
          asunto: `${documento} firmada - Centro de Metrología del Ejército`,
          parrafos: [`Estimados ${o.cliente.nombre}:`, `Adjuntamos la orden de trabajo ${numero} firmada.`],
          adjuntos: [{ nombre: `${numero}.pdf`, contenido: await this.firmas.pdfFirmado(id) }],
        },
        personaId,
      );
    }
    if (!roles.has('CMEE')) {
      throw new BadRequestException('Primero debe firmar la orden quien la recibe en el CMEE.');
    }
    const sitio = process.env.FRONTEND_URL?.replace(/\/+$/, '');
    if (!sitio) throw new BadRequestException('Falta configurar FRONTEND_URL en el servidor.');
    // Se comprueba antes de crear el enlace, que anula los anteriores.
    if (!this.correo.estado().configurado) await this.correo.enviar({ para, asunto: '', parrafos: [] });
    const { token } = await this.firmas.crearEnlace(id, personaId);
    const documento = `Enlace de firma de la orden ${numero}`;
    return this.enviarYRegistrar(
      'FIRMA_ORDEN',
      id,
      documento,
      {
        para,
        asunto: `Firme la orden de trabajo ${numero} - Centro de Metrología del Ejército`,
        parrafos: [
          `Estimados ${o.cliente.nombre}:`,
          `La orden de trabajo ${numero} está lista para la firma de ${o.firma_cliente_nombre}.`,
          'El enlace es personal, pide el número de cédula, vale 7 días y se usa una sola vez.',
        ],
        enlace: { texto: 'Revisar y firmar la orden', url: `${sitio}/firmar-orden/${token}` },
      },
      personaId,
    );
  }

  /** Solo el certificado ya firmado por el director y de un equipo entregado. */
  async certificado(id: number, personaId: number | null) {
    const c = await this.prisma.certificado.findUnique({
      where: { id },
      select: {
        ruta_archivo_certificado: true,
        nombre_original_certificado: true,
        firmas: { select: { etapa: true } },
        equipo_recepcion: {
          select: {
            estado: true,
            equipo_descripcion: true,
            orden_trabajo: { select: { orden_trabajo_fisica: true, cliente: CLIENTE } },
          },
        },
      },
    });
    if (!c) throw new NotFoundException('Certificado no encontrado');
    if (!c.firmas.some((f) => f.etapa === 'DIRECTOR')) {
      throw new BadRequestException('El certificado todavía no tiene la firma del director.');
    }
    const equipo = c.equipo_recepcion;
    if (equipo.estado !== 'FINALIZADO') {
      throw new BadRequestException(
        'El certificado se envía cuando el equipo ya se entregó (con el pago o el crédito registrado).',
      );
    }
    const { cliente, orden_trabajo_fisica } = equipo.orden_trabajo;
    const documento = `Certificado de ${equipo.equipo_descripcion} (${orden_trabajo_fisica})`.slice(0, 255);
    return this.enviarYRegistrar(
      'CERTIFICADO',
      id,
      documento,
      {
        para: this.destinatario(cliente),
        asunto: `${documento} - Centro de Metrología del Ejército`,
        parrafos: [`Estimados ${cliente.nombre}:`, `Adjuntamos el certificado de calibración de ${equipo.equipo_descripcion}.`],
        adjuntos: [await leerSubido(c.ruta_archivo_certificado, c.nombre_original_certificado)],
      },
      personaId,
    );
  }

  async factura(id: number, personaId: number | null) {
    const f = await this.prisma.factura.findUnique({
      where: { id },
      select: { numero: true, ruta_xml: true, nombre_original_xml: true, estado: true, cliente: CLIENTE },
    });
    if (!f) throw new NotFoundException('Factura no encontrada');
    if (f.estado === 'ANULADA') throw new BadRequestException('La factura está anulada.');
    if (!f.ruta_xml) {
      throw new BadRequestException('La factura no tiene el XML del SRI cargado; no hay qué adjuntar.');
    }
    const documento = `Factura ${f.numero}`;
    return this.enviarYRegistrar(
      'FACTURA',
      id,
      documento,
      {
        para: this.destinatario(f.cliente),
        asunto: `${documento} - Centro de Metrología del Ejército`,
        parrafos: [`Estimados ${f.cliente.nombre}:`, `Adjuntamos el comprobante electrónico (XML) de la factura ${f.numero}.`],
        adjuntos: [await leerSubido(f.ruta_xml, f.nombre_original_xml || `${f.numero}.xml`)],
      },
      personaId,
    );
  }
}
