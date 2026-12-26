// Firma electrónica de la nota de entrega, igual que la de la orden: primero
// quien entrega en el CMEE (con sesión) y después el cliente, desde un enlace
// personal (secreto aleatorio, cédula, un solo uso, vencimiento e intentos).
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { comprobarPdfFirmado } from '../inventario/firma-acta';
import {
  DIAS_VIGENCIA,
  MAX_INTENTOS,
  NO_VALIDO,
  exigirTitular,
  huella,
  soloAlfanumerico,
} from './firma-orden.service';
import { RecepcionEquiposService } from './recepcion-equipos.service';

@Injectable()
export class FirmaNotaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recepcion: RecepcionEquiposService,
  ) {}

  private async nota(where: { id: number } | { orden_trabajo_id: number }) {
    const nota = await this.prisma.notaEntregaOrden.findUnique({
      where,
      include: {
        equipos: { orderBy: { orden: 'asc' } },
        firmas: {
          select: { rol: true, certificado_titular: true, createdAt: true },
          orderBy: { id: 'asc' },
        },
        orden_trabajo: { select: { recibe_responsable_id: true, codigo_verificacion: true } },
      },
    });
    if (!nota) throw new NotFoundException('La orden todavía no tiene nota de entrega.');
    return nota;
  }

  private async notaPropia(ordenId: number, user: any) {
    const nota = await this.nota({ orden_trabajo_id: ordenId });
    if (!this.recepcion.puedeGestionarEntrega(user, nota.orden_trabajo.recibe_responsable_id)) {
      throw new ForbiddenException('Solo quien gestiona la entrega puede firmar la nota.');
    }
    return nota;
  }

  async estado(ordenId: number) {
    const nota = await this.prisma.notaEntregaOrden.findUnique({
      where: { orden_trabajo_id: ordenId },
      select: {
        firmas: { select: { rol: true, certificado_titular: true, createdAt: true } },
        orden_trabajo: { select: { codigo_verificacion: true } },
      },
    });
    return {
      firmas: nota?.firmas ?? [],
      codigo_verificacion: nota?.orden_trabajo.codigo_verificacion ?? null,
    };
  }

  private async ultimoPdf(notaId: number) {
    // La firma más reciente contiene todas las anteriores.
    const firma = await this.prisma.notaEntregaFirma.findFirst({
      where: { nota_id: notaId },
      orderBy: { id: 'desc' },
      select: { pdf: true },
    });
    if (!firma) throw new NotFoundException('La nota no tiene firmas');
    return Buffer.from(firma.pdf);
  }

  async pdfFirmado(ordenId: number) {
    return this.ultimoPdf((await this.nota({ orden_trabajo_id: ordenId })).id);
  }

  async firmarCmee(ordenId: number, file: Express.Multer.File | undefined, user: any) {
    const nota = await this.notaPropia(ordenId, user);
    if (nota.firmas.length) throw new BadRequestException('La nota ya tiene la firma del CMEE.');
    if (!nota.cmee_firma_nombre) {
      throw new BadRequestException('Indique en la nota quién entrega en el CMEE antes de firmar.');
    }
    const { pdf, certificado, hash } = comprobarPdfFirmado(file, { firmasEsperadas: 1 });
    exigirTitular(certificado.titular, nota.cmee_firma_nombre);
    await this.guardar(nota.id, 'CMEE', certificado, hash, pdf, user?.persona_id ?? null);
    return this.estado(ordenId);
  }

  private guardar(
    nota_id: number,
    rol: 'CMEE' | 'CLIENTE',
    certificado: { titular: string; emisor: string; numeroSerie: string },
    hash: string,
    pdf: Buffer,
    personaId: number | null,
  ) {
    return this.prisma.notaEntregaFirma.create({
      data: {
        nota_id,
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

  private exigirPasoCliente(nota: {
    firmas: { rol: string }[];
    cliente_firma_nombre: string | null;
    cliente_firma_ci: string | null;
  }) {
    if (!nota.firmas.some((f) => f.rol === 'CMEE')) {
      throw new BadRequestException('Primero debe firmar quien entrega en el CMEE.');
    }
    if (nota.firmas.some((f) => f.rol === 'CLIENTE')) {
      throw new BadRequestException('El cliente ya firmó esta nota.');
    }
    if (!nota.cliente_firma_nombre || !nota.cliente_firma_ci) {
      throw new BadRequestException('Registre en la nota el nombre y la cédula del cliente que recibe.');
    }
  }

  /** Genera el enlace para el cliente; anula los anteriores. */
  async crearEnlace(ordenId: number, user: any) {
    const nota = await this.notaPropia(ordenId, user);
    this.exigirPasoCliente(nota);
    const token = randomBytes(32).toString('base64url');
    const expira_en = new Date(Date.now() + DIAS_VIGENCIA * 24 * 60 * 60 * 1000);
    await this.prisma.$transaction([
      this.prisma.enlaceFirmaNota.updateMany({
        where: { nota_id: nota.id, usado_en: null, revocado_en: null },
        data: { revocado_en: new Date() },
      }),
      this.prisma.enlaceFirmaNota.create({
        data: { nota_id: nota.id, token_hash: huella(token), expira_en, creado_por_id: user?.persona_id ?? null },
      }),
    ]);
    return { token, expira_en };
  }

  private async validar(token: string, cedula: string) {
    const enlace = await this.prisma.enlaceFirmaNota.findUnique({ where: { token_hash: huella(token) } });
    if (!enlace || enlace.usado_en || enlace.revocado_en || enlace.expira_en < new Date()) {
      throw new BadRequestException(NO_VALIDO);
    }
    // El intento se reserva antes de comparar (peticiones simultáneas).
    const reservado = await this.prisma.enlaceFirmaNota.updateMany({
      where: { id: enlace.id, intentos_fallidos: { lt: MAX_INTENTOS } },
      data: { intentos_fallidos: { increment: 1 } },
    });
    if (!reservado.count) {
      throw new BadRequestException('El enlace se bloqueó por demasiados intentos. Pida uno nuevo.');
    }
    const nota = await this.nota({ id: enlace.nota_id });
    const esperada = soloAlfanumerico(nota.cliente_firma_ci ?? '');
    if (!esperada || soloAlfanumerico(cedula) !== esperada) {
      throw new BadRequestException('La cédula no corresponde a este enlace.');
    }
    await this.prisma.enlaceFirmaNota.update({
      where: { id: enlace.id },
      data: { intentos_fallidos: { decrement: 1 } },
    });
    this.exigirPasoCliente(nota);
    return { enlace, nota };
  }

  /** Datos con los que la página pública ubica el sello del cliente. */
  async consultar(token: string, cedula: string) {
    const { nota } = await this.validar(token, cedula);
    const dia = (f: Date | null) => (f ? f.toISOString().slice(0, 10) : '');
    return {
      numero: nota.numero,
      firmante: nota.cliente_firma_nombre,
      nota: {
        numero: nota.numero,
        fecha_egreso: dia(nota.fecha_egreso),
        cliente: nota.cliente,
        representante: nota.representante,
        direccion: nota.direccion,
        telefono: nota.telefono,
        observaciones: nota.observaciones ?? '',
        envio_fecha: dia(nota.envio_fecha),
        equipos: nota.equipos.map((e) => ({ equipo: e.equipo })),
      },
    };
  }

  async pdfPublico(token: string, cedula: string) {
    const { nota } = await this.validar(token, cedula);
    return this.ultimoPdf(nota.id);
  }

  async firmarCliente(token: string, cedula: string, file: Express.Multer.File | undefined) {
    const { enlace, nota } = await this.validar(token, cedula);
    const { pdf, certificado, hash } = comprobarPdfFirmado(file, {
      firmasEsperadas: 2,
      anterior: await this.ultimoPdf(nota.id),
    });
    exigirTitular(certificado.titular, nota.cliente_firma_nombre!);
    await this.guardar(nota.id, 'CLIENTE', certificado, hash, pdf, null);
    await this.prisma.enlaceFirmaNota.update({ where: { id: enlace.id }, data: { usado_en: new Date() } });
    return { ok: true };
  }
}
