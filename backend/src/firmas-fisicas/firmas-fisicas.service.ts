import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { decodificarNombreArchivo } from '../common/helpers/encoding';
import { TipoDocumento, documentosDeEntrega } from './documentos-firmados';

/** Se mira el contenido, no el nombre ni el tipo que dice el navegador. */
function tipoDeArchivo(b: Buffer) {
  if (b.subarray(0, 4).toString() === '%PDF') return 'application/pdf';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  return null;
}

@Injectable()
export class FirmasFisicasService {
  constructor(private readonly prisma: PrismaService) {}

  private tipo(valor: string): TipoDocumento {
    const tipo = valor.toUpperCase();
    if (tipo !== 'PROFORMA' && tipo !== 'ORDEN' && tipo !== 'NOTA') {
      throw new NotFoundException('Tipo de documento no válido');
    }
    return tipo;
  }

  private clave(tipo: string, id: number) {
    return { tipo_referencia_id: { tipo: this.tipo(tipo), referencia_id: id } };
  }

  private async exigirDocumento(tipo: TipoDocumento, id: number) {
    if (tipo === 'PROFORMA') {
      const p = await this.prisma.proforma.findUnique({ where: { id }, select: { estado: true } });
      if (!p) throw new NotFoundException('Proforma no encontrada');
      if (p.estado === 'CANCELADA') throw new BadRequestException('La proforma está cancelada.');
      return;
    }
    const orden = await this.prisma.ordenTrabajo.findUnique({
      where: { id },
      select: { nota_entrega: { select: { id: true } } },
    });
    if (!orden) throw new NotFoundException('Orden de trabajo no encontrada');
    if (tipo === 'NOTA' && !orden.nota_entrega) {
      throw new BadRequestException('Primero llene la nota de entrega.');
    }
  }

  entrega(ordenId: number) {
    return documentosDeEntrega(this.prisma, ordenId);
  }

  async estado(tipo: string, id: number) {
    const registro = await this.prisma.documentoFirmadoFisico.findUnique({
      where: this.clave(tipo, id),
      select: { nombre_original: true, createdAt: true },
    });
    return { registro };
  }

  async archivo(tipo: string, id: number) {
    const doc = await this.prisma.documentoFirmadoFisico.findUnique({
      where: this.clave(tipo, id),
      select: { contenido: true, mime: true, nombre_original: true },
    });
    if (!doc) throw new NotFoundException('No se ha subido el documento firmado.');
    return doc;
  }

  async guardar(tipo: string, id: number, file: Express.Multer.File | undefined, personaId: number | null) {
    const t = this.tipo(tipo);
    const mime = file?.buffer && tipoDeArchivo(file.buffer);
    if (!mime) {
      throw new BadRequestException('Adjunte el documento firmado: PDF o foto JPG o PNG.');
    }
    await this.exigirDocumento(t, id);
    const datos = {
      contenido: file!.buffer,
      mime,
      nombre_original: decodificarNombreArchivo(file!.originalname).slice(0, 255),
      registrado_por_id: personaId,
      createdAt: new Date(),
    };
    await this.prisma.documentoFirmadoFisico.upsert({
      where: this.clave(t, id),
      create: { ...datos, tipo: t, referencia_id: id },
      update: datos,
      select: { id: true },
    });
    return this.estado(t, id);
  }

  async quitar(tipo: string, id: number) {
    await this.prisma.documentoFirmadoFisico.deleteMany({
      where: { tipo: this.tipo(tipo), referencia_id: id },
    });
    return { registro: null };
  }
}
