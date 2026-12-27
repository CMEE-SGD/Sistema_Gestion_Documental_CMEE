// Qué documento se envía en cada caso y con qué condiciones. El destinatario es
// siempre el correo registrado del cliente.
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { readFile } from 'fs/promises';
import { extname, join, resolve } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { FirmaOrdenService } from '../recepcion-equipos/firma-orden.service';
import { Adjunto, CorreoService, Mensaje } from './correo.service';
import { archivoFisico } from '../firmas-fisicas/documentos-firmados';
import { EnviarCorreoDto } from './dto/enviar-correo.dto';

export const TIPOS_ENVIO = ['PROFORMA', 'ORDEN', 'FIRMA_ORDEN', 'CERTIFICADO', 'FACTURA'] as const;
export type TipoEnvio = (typeof TIPOS_ENVIO)[number];
export type Documento = 'proforma' | 'orden' | 'certificado' | 'certificados' | 'factura';

/** Muchos servidores rechazan correos de más de 25 MB, y adjuntar los infla un tercio. */
const MAXIMO_ADJUNTOS = 18 * 1024 * 1024;

const CLIENTE = { select: { nombre: true, email: true } };

/** Correo ya redactado, todavía sin enviar. */
interface Borrador {
  tipo: TipoEnvio;
  /** Lo que queda en el historial: una fila por documento enviado. */
  registros: { referencia_id: number; documento: string }[];
  mensaje: Mensaje;
  /** Lo que no entra en el envío, con el motivo. */
  omitidos?: string[];
  /** El enlace de firma se crea solo al enviar: cada uno anula los anteriores. */
  enlace?: { texto: string; crear: () => Promise<string> };
}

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

/** El nombre que escribió quien envía, sin caracteres de ruta y con la extensión de antes. */
function nombreAdjunto(propuesto: string, original: string): string {
  const extension = extname(original);
  let base = propuesto.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (extension && base.toLowerCase().endsWith(extension.toLowerCase())) {
    base = base.slice(0, -extension.length);
  }
  base = base.replace(/^[.\s]+|[.\s]+$/g, '');
  if (!base) throw new BadRequestException('Escriba el nombre de cada archivo.');
  return base + extension;
}

/** Dos archivos con el mismo nombre se pisarían al descargarlos. */
function sinRepetir(adjuntos: Adjunto[]): Adjunto[] {
  const usados = new Set<string>();
  return adjuntos.map((a) => {
    const extension = extname(a.nombre);
    const base = a.nombre.slice(0, a.nombre.length - extension.length);
    let nombre = a.nombre;
    for (let n = 2; usados.has(nombre.toLowerCase()); n++) nombre = `${base} (${n})${extension}`;
    usados.add(nombre.toLowerCase());
    return { ...a, nombre };
  });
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

  /** Lo que se muestra para revisarlo antes de enviar. */
  async vista(documento: Documento, id: number) {
    const { mensaje, enlace, omitidos } = await this.borrador(documento, id, null);
    return {
      para: mensaje.para,
      asunto: mensaje.asunto,
      mensaje: mensaje.parrafos.join('\n\n'),
      adjuntos: (mensaje.adjuntos ?? []).map((a) => ({ id: a.id ?? null, nombre: a.nombre })),
      enlace: enlace?.texto ?? null,
      omitidos: omitidos ?? [],
    };
  }

  /** Envía el correo, con los cambios que se hicieron al revisarlo. */
  async enviar(documento: Documento, id: number, personaId: number | null, cambios: EnviarCorreoDto = {}) {
    const borrador = await this.borrador(documento, id, personaId);
    const mensaje = { ...borrador.mensaje };
    if (cambios.asunto !== undefined) {
      mensaje.asunto = cambios.asunto.replace(/\s+/g, ' ').trim();
      if (!mensaje.asunto) throw new BadRequestException('Escriba el asunto del correo.');
    }
    if (cambios.mensaje !== undefined) {
      mensaje.parrafos = cambios.mensaje
        .replace(/\r/g, '')
        .split(/\n\s*\n/)
        .map((parrafo) => parrafo.trim())
        .filter(Boolean);
      if (!mensaje.parrafos.length) throw new BadRequestException('Escriba el mensaje del correo.');
    }
    if (cambios.adjuntos) {
      const actuales = mensaje.adjuntos ?? [];
      const nombres = new Map(cambios.adjuntos.map((a) => [a.id, a.nombre]));
      // Lo que se envía tiene que ser lo que se revisó.
      if (nombres.size !== actuales.length || !actuales.every((a) => nombres.has(a.id!))) {
        throw new BadRequestException(
          'Los certificados cambiaron desde que abrió la ventana. Ciérrela y ábrala de nuevo.',
        );
      }
      mensaje.adjuntos = sinRepetir(
        actuales.map((a) => ({ ...a, nombre: nombreAdjunto(nombres.get(a.id!)!, a.nombre) })),
      );
    }
    if (borrador.enlace) {
      // Se comprueba antes de crear el enlace, que anula los anteriores.
      if (!this.correo.estado().configurado) await this.correo.enviar(mensaje);
      mensaje.enlace = { texto: borrador.enlace.texto, url: await borrador.enlace.crear() };
    }
    await this.correo.enviar(mensaje);
    const [primero] = await Promise.all(
      borrador.registros.map((r) =>
        this.prisma.envioCorreo.create({
          data: { ...r, tipo: borrador.tipo, destinatario: mensaje.para, enviado_por_id: personaId },
          select: { documento: true, destinatario: true, createdAt: true },
        }),
      ),
    );
    return primero;
  }

  private borrador(documento: Documento, id: number, personaId: number | null): Promise<Borrador> {
    switch (documento) {
      case 'proforma':
        return this.proforma(id);
      case 'orden':
        return this.orden(id, personaId);
      case 'certificado':
        return this.certificado(id);
      case 'certificados':
        return this.certificadosDeOrden(id);
      case 'factura':
        return this.factura(id);
    }
  }

  private async proforma(id: number): Promise<Borrador> {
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
    const escaneada = await archivoFisico(this.prisma, 'PROFORMA', id, p.numero);
    if (!escaneada && (!roles.has('SERVICIO_CLIENTE') || !roles.has('JEFE_SEC'))) {
      throw new BadRequestException(
        'La proforma se envía cuando la firman Servicio al Cliente y el Jefe de SEC.',
      );
    }
    const documento = `Proforma ${p.numero}`;
    return {
      tipo: 'PROFORMA',
      registros: [{ referencia_id: id, documento }],
      mensaje: {
        para: this.destinatario(p.cliente),
        asunto: `${documento} - Centro de Metrología del Ejército`,
        parrafos: [`Estimados ${p.cliente.nombre}:`, `Adjuntamos la proforma ${p.numero}, firmada.`],
        adjuntos: [escaneada ?? { nombre: `${p.numero}.pdf`, contenido: Buffer.from(p.firmas[0].pdf) }],
      },
    };
  }

  /**
   * Con las dos firmas, envía la orden firmada. Con solo la del CMEE, envía el
   * enlace para que el cliente firme (RF-05).
   */
  private async orden(id: number, personaId: number | null): Promise<Borrador> {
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

    const escaneada = await archivoFisico(this.prisma, 'ORDEN', id, numero);
    if (escaneada || roles.has('CLIENTE')) {
      const documento = `Orden de trabajo ${numero}`;
      return {
        tipo: 'ORDEN',
        registros: [{ referencia_id: id, documento }],
        mensaje: {
          para,
          asunto: `${documento} firmada - Centro de Metrología del Ejército`,
          parrafos: [`Estimados ${o.cliente.nombre}:`, `Adjuntamos la orden de trabajo ${numero} firmada.`],
          adjuntos: [escaneada ?? { nombre: `${numero}.pdf`, contenido: await this.firmas.pdfFirmado(id) }],
        },
      };
    }
    if (!roles.has('CMEE')) {
      throw new BadRequestException('Primero debe firmar la orden quien la recibe en el CMEE.');
    }
    const sitio = process.env.FRONTEND_URL?.replace(/\/+$/, '');
    if (!sitio) throw new BadRequestException('Falta configurar FRONTEND_URL en el servidor.');
    const documento = `Enlace de firma de la orden ${numero}`;
    return {
      tipo: 'FIRMA_ORDEN',
      registros: [{ referencia_id: id, documento }],
      mensaje: {
        para,
        asunto: `Firme la orden de trabajo ${numero} - Centro de Metrología del Ejército`,
        parrafos: [
          `Estimados ${o.cliente.nombre}:`,
          `La orden de trabajo ${numero} está lista para la firma de ${o.firma_cliente_nombre}.`,
          'El enlace es personal, pide el número de cédula, vale 7 días y se usa una sola vez.',
        ],
      },
      enlace: {
        texto: 'Revisar y firmar la orden',
        crear: async () => `${sitio}/firmar-orden/${(await this.firmas.crearEnlace(id, personaId)).token}`,
      },
    };
  }

  /** Solo el certificado ya firmado por el director y de un equipo entregado. */
  private async certificado(id: number): Promise<Borrador> {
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
    return {
      tipo: 'CERTIFICADO',
      registros: [{ referencia_id: id, documento }],
      mensaje: {
        para: this.destinatario(cliente),
        asunto: `${documento} - Centro de Metrología del Ejército`,
        parrafos: [`Estimados ${cliente.nombre}:`, `Adjuntamos el certificado de calibración de ${equipo.equipo_descripcion}.`],
        adjuntos: [
          { ...(await leerSubido(c.ruta_archivo_certificado, c.nombre_original_certificado)), id },
        ],
      },
    };
  }

  /** Todos los certificados de la orden que ya se pueden entregar, en un solo correo. */
  private async certificadosDeOrden(ordenId: number): Promise<Borrador> {
    const orden = await this.prisma.ordenTrabajo.findUnique({
      where: { id: ordenId },
      select: {
        orden_trabajo_fisica: true,
        cliente: CLIENTE,
        equipos: {
          orderBy: { id: 'asc' },
          select: {
            estado: true,
            equipo_descripcion: true,
            codigo_serie: true,
            certificados: {
              orderBy: { id: 'desc' },
              select: {
                id: true,
                ruta_archivo_certificado: true,
                nombre_original_certificado: true,
                firmas: { select: { etapa: true } },
              },
            },
          },
        },
      },
    });
    if (!orden) throw new NotFoundException('Orden de trabajo no encontrada');
    const numero = orden.orden_trabajo_fisica;

    const adjuntos: Adjunto[] = [];
    const registros: Borrador['registros'] = [];
    const incluidos: string[] = [];
    const omitidos: string[] = [];
    let peso = 0;
    for (const equipo of orden.equipos) {
      const nombre = equipo.codigo_serie
        ? `${equipo.equipo_descripcion} (serie ${equipo.codigo_serie})`
        : equipo.equipo_descripcion;
      const certificado = equipo.certificados.find((c) => c.firmas.some((f) => f.etapa === 'DIRECTOR'));
      if (!certificado) {
        omitidos.push(`${nombre}: sin certificado firmado por el director.`);
        continue;
      }
      if (equipo.estado !== 'FINALIZADO') {
        omitidos.push(`${nombre}: el equipo todavía no se entrega.`);
        continue;
      }
      let adjunto: Adjunto;
      try {
        adjunto = await leerSubido(certificado.ruta_archivo_certificado, certificado.nombre_original_certificado);
      } catch {
        omitidos.push(`${nombre}: el archivo ya no está en el servidor.`);
        continue;
      }
      peso += adjunto.contenido.length;
      adjuntos.push({ ...adjunto, id: certificado.id });
      registros.push({
        referencia_id: certificado.id,
        documento: `Certificado de ${equipo.equipo_descripcion} (${numero})`.slice(0, 255),
      });
      incluidos.push(`• ${nombre}`);
    }
    if (!adjuntos.length) {
      throw new BadRequestException(
        `La orden ${numero} no tiene certificados listos para enviar. ${omitidos.join(' ')}`,
      );
    }
    if (peso > MAXIMO_ADJUNTOS) {
      throw new BadRequestException(
        `Los certificados pesan ${(peso / 1024 / 1024).toFixed(1)} MB y no caben en un correo: envíelos de uno en uno.`,
      );
    }
    return {
      tipo: 'CERTIFICADO',
      registros,
      omitidos,
      mensaje: {
        para: this.destinatario(orden.cliente),
        asunto: `Certificados de calibración de la orden ${numero} - Centro de Metrología del Ejército`,
        parrafos: [
          `Estimados ${orden.cliente.nombre}:`,
          `Adjuntamos los certificados de calibración de la orden de trabajo ${numero}:`,
          incluidos.join('\n'),
        ],
        adjuntos: sinRepetir(adjuntos),
      },
    };
  }

  private async factura(id: number): Promise<Borrador> {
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
    return {
      tipo: 'FACTURA',
      registros: [{ referencia_id: id, documento }],
      mensaje: {
        para: this.destinatario(f.cliente),
        asunto: `${documento} - Centro de Metrología del Ejército`,
        parrafos: [`Estimados ${f.cliente.nombre}:`, `Adjuntamos el comprobante electrónico (XML) de la factura ${f.numero}.`],
        adjuntos: [await leerSubido(f.ruta_xml, f.nombre_original_xml || `${f.numero}.xml`)],
      },
    };
  }
}
