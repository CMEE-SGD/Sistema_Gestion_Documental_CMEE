// Enlaces de firma: permiten que una persona SIN acceso al módulo firme el acta
// que le corresponde desde una página pública.
//
// Protecciones, porque la página no exige iniciar sesión:
//  - el enlace lleva un secreto aleatorio de 256 bits (solo se guarda su huella);
//  - sirve para un paso concreto, de una persona concreta, una sola vez, vence y
//    se anula al generar otro;
//  - además hay que indicar la cédula de esa persona (5 intentos como máximo);
//  - el certificado de firma debe corresponder a sus apellidos.
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ActasService } from './actas.service';
import { BienesService } from './bienes.service';
import { PERSONA_FIRMANTE } from './firma-acta';

export const DIAS_VIGENCIA_ENLACE = 7;
export const MAX_INTENTOS_CEDULA = 5;

export type TipoDocumento = 'ACTA' | 'PRESTAMO';

const ROL_POR_ESTADO = {
  PENDIENTE_AUTORIZACION: { rol: 'AUTORIZA', persona: 'autoriza' },
  PENDIENTE_ENTREGA: { rol: 'ENTREGA', persona: 'entrega' },
  PENDIENTE_RECEPCION: { rol: 'RECIBE', persona: 'recibe' },
} as const;

const NO_VALIDO = 'El enlace no es válido, ya se usó o venció. Pida uno nuevo.';
const huella = (token: string) => createHash('sha256').update(token).digest('hex');
const soloAlfanumerico = (t: string) => t.replace(/[^0-9A-Za-z]/g, '').toUpperCase();

@Injectable()
export class EnlacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly actas: ActasService,
    private readonly bienes: BienesService,
  ) {}

  private documento(tipo: TipoDocumento, id: number) {
    return tipo === 'ACTA' ? this.actas.findOne(id) : this.bienes.findPrestamo(id);
  }

  /**
   * Datos que muestra la página a la que apunta el QR del sello. Es pública:
   * solo identifica el acta y sus firmas (sin cédulas ni detalle de bienes).
   */
  async verificar(codigoVerificacion: string) {
    const select = {
      codigo: true,
      estado: true,
      createdAt: true,
      autoriza: PERSONA_FIRMANTE,
      entrega: PERSONA_FIRMANTE,
      recibe: PERSONA_FIRMANTE,
      firmas: {
        select: { rol: true, titular_certificado: true, emisor: true, numero_serie: true, firmado_en: true },
        orderBy: { id: 'asc' },
      },
    } as const;
    const where = { codigo_verificacion: codigoVerificacion };
    const acta = await this.prisma.actaEntrega.findUnique({ where, select });
    const doc = acta ?? (await this.prisma.prestamoBien.findUnique({ where, select }));
    if (!doc) throw new NotFoundException('Código de verificación no encontrado');
    const persona = { AUTORIZA: doc.autoriza, ENTREGA: doc.entrega, RECIBE: doc.recibe };
    return {
      tipo: acta ? 'ACTA' : 'PRESTAMO',
      codigo: doc.codigo,
      estado: doc.estado,
      fecha: doc.createdAt,
      firmas: doc.firmas.map((f) => {
        const p = persona[f.rol];
        return {
          rol: f.rol,
          firmante: [p.grado, p.nombre, p.apellidos].filter(Boolean).join(' '),
          fecha: f.firmado_en,
          certificado_titular: f.titular_certificado,
          certificado_emisor: f.emisor,
          certificado_numero_serie: f.numero_serie,
        };
      }),
    };
  }

  /** Genera el enlace para quien debe firmar AHORA; anula los anteriores. */
  async crear(tipo: TipoDocumento, id: number, creadorId: number | null) {
    const doc = await this.documento(tipo, id);
    const paso = ROL_POR_ESTADO[doc.estado as keyof typeof ROL_POR_ESTADO];
    if (!paso) throw new BadRequestException('Este documento no espera ninguna firma.');
    const persona = doc[paso.persona];
    if (!persona.cedula_identidad) {
      throw new BadRequestException(
        `${persona.nombre} ${persona.apellidos} no tiene cédula registrada en Personal; es necesaria para firmar con enlace.`,
      );
    }
    const token = randomBytes(32).toString('base64url');
    const expira = new Date(Date.now() + DIAS_VIGENCIA_ENLACE * 24 * 60 * 60 * 1000);
    const destino = tipo === 'ACTA' ? { acta_id: id } : { prestamo_id: id };

    await this.prisma.$transaction([
      this.prisma.enlaceFirma.updateMany({
        where: { ...destino, rol: paso.rol, usado_en: null, revocado_en: null },
        data: { revocado_en: new Date() },
      }),
      this.prisma.enlaceFirma.create({
        data: {
          ...destino,
          token_hash: huella(token),
          rol: paso.rol,
          persona_id: persona.id,
          expira_en: expira,
          creado_por_id: creadorId,
        },
      }),
    ]);
    return { token, expira_en: expira, rol: paso.rol, persona };
  }

  /** Valida enlace + cédula + que el documento siga esperando esa firma. */
  private async validar(token: string, cedula: string) {
    const enlace = await this.prisma.enlaceFirma.findUnique({
      where: { token_hash: huella(token) },
      include: { persona: { select: { cedula_identidad: true, estado: true } } },
    });
    if (!enlace || enlace.usado_en || enlace.revocado_en || enlace.expira_en < new Date()) {
      throw new BadRequestException(NO_VALIDO);
    }
    // El intento se reserva antes de comparar: peticiones simultáneas no
    // pueden superar el máximo.
    const reservado = await this.prisma.enlaceFirma.updateMany({
      where: { id: enlace.id, intentos_fallidos: { lt: MAX_INTENTOS_CEDULA } },
      data: { intentos_fallidos: { increment: 1 } },
    });
    if (reservado.count === 0) {
      throw new BadRequestException('El enlace se bloqueó por demasiados intentos. Pida uno nuevo.');
    }
    const esperada = soloAlfanumerico(enlace.persona.cedula_identidad ?? '');
    if (!esperada || soloAlfanumerico(cedula) !== esperada || enlace.persona.estado !== 'ACTIVO') {
      throw new BadRequestException('La cédula no corresponde a este enlace.');
    }
    await this.prisma.enlaceFirma.update({
      where: { id: enlace.id },
      data: { intentos_fallidos: { decrement: 1 } },
    });

    const tipo: TipoDocumento = enlace.acta_id ? 'ACTA' : 'PRESTAMO';
    const id = (enlace.acta_id ?? enlace.prestamo_id) as number;
    const doc = await this.documento(tipo, id);
    const paso = ROL_POR_ESTADO[doc.estado as keyof typeof ROL_POR_ESTADO];
    if (!paso || paso.rol !== enlace.rol || doc[paso.persona].id !== enlace.persona_id) {
      throw new BadRequestException('Este documento ya no espera su firma.');
    }
    return { enlace, tipo, id, doc };
  }

  /** Datos que necesita la página pública para mostrar (o generar) el acta. */
  async consultar(token: string, cedula: string) {
    const { enlace, tipo, doc } = await this.validar(token, cedula);
    // Solo lo necesario para mostrar o generar el acta.
    const documento: any = { ...doc };
    delete documento.creada_por;
    delete documento.informes;
    documento.firmas = doc.firmas.map((f) => ({ rol: f.rol }));
    if (documento.detalles) {
      documento.detalles = documento.detalles.map((d: any) => ({
        ...d,
        producto: { codigo: d.producto.codigo, nombre: d.producto.nombre, unidad: d.producto.unidad },
      }));
    }
    return { tipo, rol: enlace.rol, documento };
  }

  async obtenerPdf(token: string, cedula: string) {
    const { tipo, id } = await this.validar(token, cedula);
    const r = tipo === 'ACTA' ? await this.actas.obtenerPdf(id) : await this.bienes.obtenerPdf(id);
    return { nombre: 'acta', pdf: r.pdf };
  }

  async firmar(token: string, cedula: string, archivo: Express.Multer.File | undefined) {
    if (!archivo) throw new NotFoundException('Falta el PDF firmado');
    const { enlace, tipo, id } = await this.validar(token, cedula);
    const opciones = { enlaceId: enlace.id };
    if (tipo === 'ACTA') await this.actas.firmar(id, archivo, enlace.persona_id, opciones);
    else await this.bienes.firmar(id, archivo, enlace.persona_id, opciones);
    return { ok: true };
  }
}
