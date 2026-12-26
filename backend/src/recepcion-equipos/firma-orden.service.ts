// Firma electrónica de la orden de trabajo. Primero firma, con sesión, quien
// recibe en el CMEE; después el cliente, que no usa el sistema, firma sobre ese
// mismo PDF desde un enlace personal (protegido como los de las actas:
// secreto aleatorio, cédula, un solo uso, vencimiento e intentos limitados).
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { comprobarPdfFirmado, titularCoincide } from '../inventario/firma-acta';

export const DIAS_VIGENCIA = 7;
export const MAX_INTENTOS = 5;
export const NO_VALIDO = 'El enlace no es válido, ya se usó o venció. Pida uno nuevo.';
const TRATAMIENTOS = /^(ing|lic|sr|sra|srta|dr|dra|abg|arq|msc|tec|tnte|cptn|mayo|tcrn|crnl|sgos|cbop|sldo)$/i;

export const huella = (t: string) => createHash('sha256').update(t).digest('hex');
export const soloAlfanumerico = (t: string) => t.replace(/[^0-9A-Za-z]/g, '').toUpperCase();

/** El nombre escrito puede llevar título o un solo nombre: bastan dos palabras. */
export function exigirTitular(titular: string, nombre: string) {
  const palabras = nombre
    .split(/[^\p{L}]+/u)
    .filter((p) => p.length > 2 && !TRATAMIENTOS.test(p));
  const n = palabras.filter((p) => titularCoincide(titular, p)).length;
  if (n === 0 || n < Math.min(2, palabras.length)) {
    throw new BadRequestException(`El certificado es de "${titular}" y la orden indica "${nombre}".`);
  }
}

@Injectable()
export class FirmaOrdenService {
  constructor(private readonly prisma: PrismaService) {}

  private async orden(id: number) {
    const orden = await this.prisma.ordenTrabajo.findUnique({
      where: { id },
      select: {
        id: true,
        orden_trabajo_fisica: true,
        codigo_verificacion: true,
        firma_cliente_nombre: true,
        firma_cliente_ci: true,
        firma_cmee_nombre: true,
        recibe_responsable: { select: { nombre: true, apellidos: true } },
        firmas: { select: { rol: true, certificado_titular: true, createdAt: true } },
      },
    });
    if (!orden) throw new NotFoundException('Orden de trabajo no encontrada');
    return orden;
  }

  async estado(id: number) {
    const { firmas, codigo_verificacion } = await this.orden(id);
    return { firmas, codigo_verificacion };
  }

  /** Página pública del QR: identifica la orden y sus firmas, sin cédulas. */
  async verificar(codigo: string) {
    const orden = await this.prisma.ordenTrabajo.findUnique({
      where: { codigo_verificacion: codigo },
      select: {
        orden_trabajo_fisica: true,
        fecha_ingreso: true,
        cliente: { select: { nombre: true } },
        _count: { select: { equipos: true } },
        firmas: {
          select: { rol: true, certificado_titular: true, createdAt: true },
          orderBy: { id: 'asc' },
        },
        nota_entrega: {
          select: {
            firmas: {
              select: { rol: true, certificado_titular: true, createdAt: true },
              orderBy: { id: 'asc' },
            },
          },
        },
      },
    });
    if (!orden) throw new NotFoundException('Código de verificación no encontrado.');
    return {
      numero: orden.orden_trabajo_fisica,
      fecha_ingreso: orden.fecha_ingreso,
      cliente: orden.cliente.nombre,
      equipos: orden._count.equipos,
      firmas: [
        ...orden.firmas.map((f) => ({
          cargo: f.rol === 'CMEE' ? 'Recibe conforme (CMEE)' : 'Entrega conforme (cliente)',
          certificado_titular: f.certificado_titular,
          fecha: f.createdAt,
        })),
        ...(orden.nota_entrega?.firmas ?? []).map((f) => ({
          cargo:
            f.rol === 'CMEE'
              ? 'Nota de entrega: entrega conforme (CMEE)'
              : 'Nota de entrega: conforme (cliente)',
          certificado_titular: f.certificado_titular,
          fecha: f.createdAt,
        })),
      ],
    };
  }

  async pdfFirmado(id: number) {
    // La firma más reciente contiene todas las anteriores.
    const firma = await this.prisma.ordenTrabajoFirma.findFirst({
      where: { orden_id: id },
      orderBy: { id: 'desc' },
      select: { pdf: true },
    });
    if (!firma) throw new NotFoundException('La orden no tiene firmas');
    return Buffer.from(firma.pdf);
  }

  async firmarCmee(id: number, file: Express.Multer.File | undefined, personaId: number | null) {
    const orden = await this.orden(id);
    if (orden.firmas.length) throw new BadRequestException('La orden ya tiene la firma del CMEE.');
    const r = orden.recibe_responsable;
    const nombre = orden.firma_cmee_nombre || `${r?.nombre ?? ''} ${r?.apellidos ?? ''}`.trim();
    if (!nombre) {
      throw new BadRequestException('Edite la orden e indique quién recibe en el CMEE antes de firmar.');
    }
    const { pdf, certificado, hash } = comprobarPdfFirmado(file, { firmasEsperadas: 1 });
    exigirTitular(certificado.titular, nombre);
    await this.guardar(id, 'CMEE', certificado, hash, pdf, personaId);
    return this.estado(id);
  }

  private guardar(
    orden_id: number,
    rol: 'CMEE' | 'CLIENTE',
    certificado: { titular: string; emisor: string; numeroSerie: string },
    hash: string,
    pdf: Buffer,
    personaId: number | null,
  ) {
    return this.prisma.ordenTrabajoFirma.create({
      data: {
        orden_id,
        rol,
        certificado_titular: certificado.titular,
        certificado_emisor: certificado.emisor,
        certificado_numero_serie: certificado.numeroSerie,
        hash_documento: hash,
        pdf,
        firmado_por_id: personaId,
      },
    });
  }

  private exigirPasoCliente(orden: { firmas: { rol: string }[]; firma_cliente_nombre: string | null; firma_cliente_ci: string | null }) {
    if (!orden.firmas.some((f) => f.rol === 'CMEE')) {
      throw new BadRequestException('Primero debe firmar quien recibe en el CMEE.');
    }
    if (orden.firmas.some((f) => f.rol === 'CLIENTE')) {
      throw new BadRequestException('El cliente ya firmó esta orden.');
    }
    if (!orden.firma_cliente_nombre || !orden.firma_cliente_ci) {
      throw new BadRequestException(
        'Edite la orden y registre el nombre y la cédula de quien entrega (cliente).',
      );
    }
  }

  /** Genera el enlace para el cliente; anula los anteriores. */
  async crearEnlace(id: number, creadorId: number | null) {
    this.exigirPasoCliente(await this.orden(id));
    const token = randomBytes(32).toString('base64url');
    const expira_en = new Date(Date.now() + DIAS_VIGENCIA * 24 * 60 * 60 * 1000);
    await this.prisma.$transaction([
      this.prisma.enlaceFirmaOrden.updateMany({
        where: { orden_id: id, usado_en: null, revocado_en: null },
        data: { revocado_en: new Date() },
      }),
      this.prisma.enlaceFirmaOrden.create({
        data: { orden_id: id, token_hash: huella(token), expira_en, creado_por_id: creadorId },
      }),
    ]);
    return { token, expira_en };
  }

  private async validar(token: string, cedula: string) {
    const enlace = await this.prisma.enlaceFirmaOrden.findUnique({ where: { token_hash: huella(token) } });
    if (!enlace || enlace.usado_en || enlace.revocado_en || enlace.expira_en < new Date()) {
      throw new BadRequestException(NO_VALIDO);
    }
    // El intento se reserva antes de comparar (peticiones simultáneas).
    const reservado = await this.prisma.enlaceFirmaOrden.updateMany({
      where: { id: enlace.id, intentos_fallidos: { lt: MAX_INTENTOS } },
      data: { intentos_fallidos: { increment: 1 } },
    });
    if (!reservado.count) {
      throw new BadRequestException('El enlace se bloqueó por demasiados intentos. Pida uno nuevo.');
    }
    const orden = await this.orden(enlace.orden_id);
    const esperada = soloAlfanumerico(orden.firma_cliente_ci ?? '');
    if (!esperada || soloAlfanumerico(cedula) !== esperada) {
      throw new BadRequestException('La cédula no corresponde a este enlace.');
    }
    await this.prisma.enlaceFirmaOrden.update({
      where: { id: enlace.id },
      data: { intentos_fallidos: { decrement: 1 } },
    });
    this.exigirPasoCliente(orden);
    return { enlace, orden };
  }

  async consultar(token: string, cedula: string) {
    const { orden } = await this.validar(token, cedula);
    return { numero: orden.orden_trabajo_fisica, firmante: orden.firma_cliente_nombre };
  }

  async pdfPublico(token: string, cedula: string) {
    const { orden } = await this.validar(token, cedula);
    return this.pdfFirmado(orden.id);
  }

  async firmarCliente(token: string, cedula: string, file: Express.Multer.File | undefined) {
    const { enlace, orden } = await this.validar(token, cedula);
    const { pdf, certificado, hash } = comprobarPdfFirmado(file, {
      firmasEsperadas: 2,
      anterior: await this.pdfFirmado(orden.id),
    });
    exigirTitular(certificado.titular, orden.firma_cliente_nombre!);
    await this.guardar(orden.id, 'CLIENTE', certificado, hash, pdf, null);
    await this.prisma.enlaceFirmaOrden.update({ where: { id: enlace.id }, data: { usado_en: new Date() } });
    return { ok: true };
  }
}
