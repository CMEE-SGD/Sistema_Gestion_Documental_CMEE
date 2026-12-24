import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EstadoActa, Prisma, RolFirmaActa } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  PERSONA_FIRMANTE as PERSONA,
  comprobarPdfFirmado,
  nuevoCodigoVerificacion,
  titularCoincide,
} from './firma-acta';
import { CreateActaDto } from './dto/acta.dto';

/** Orden obligatorio de las firmas: autoriza → entrega → recibe. */
const PASOS: Record<
  string,
  { rol: RolFirmaActa; campo: 'autoriza_id' | 'entrega_id' | 'recibe_id'; firma: number; siguiente: EstadoActa }
> = {
  PENDIENTE_AUTORIZACION: { rol: 'AUTORIZA', campo: 'autoriza_id', firma: 1, siguiente: 'PENDIENTE_ENTREGA' },
  PENDIENTE_ENTREGA: { rol: 'ENTREGA', campo: 'entrega_id', firma: 2, siguiente: 'PENDIENTE_RECEPCION' },
  PENDIENTE_RECEPCION: { rol: 'RECIBE', campo: 'recibe_id', firma: 3, siguiente: 'ENTREGADA' },
};

// Todo menos los bytes del PDF, que solo viajan por su propio endpoint.
const SELECT_ACTA = {
  id: true,
  codigo: true,
  codigo_verificacion: true,
  estado: true,
  motivo: true,
  destino: true,
  autoriza_id: true,
  entrega_id: true,
  recibe_id: true,
  autoriza: PERSONA,
  entrega: PERSONA,
  recibe: PERSONA,
  creada_por: PERSONA,
  fecha_entrega: true,
  anulada_motivo: true,
  anulada_en: true,
  createdAt: true,
  detalles: {
    select: {
      id: true,
      cantidad: true,
      producto: { select: { id: true, codigo: true, nombre: true, unidad: true, stock_actual: true } },
    },
    orderBy: { id: 'asc' },
  },
  firmas: {
    select: {
      rol: true,
      persona_id: true,
      titular_certificado: true,
      emisor: true,
      numero_serie: true,
      titular_coincide: true,
      por_enlace: true,
      firmado_en: true,
    },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.ActaEntregaSelect;

@Injectable()
export class ActasService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Personas que pueden figurar en un acta: todo el personal activo. Quien no
   * tiene acceso al módulo (`tiene_acceso` falso) firma con un enlace público.
   */
  async firmantes() {
    const personas = await this.prisma.persona.findMany({
      where: { estado: 'ACTIVO' },
      select: {
        ...PERSONA.select,
        usuario: {
          select: {
            estado_cuenta: true,
            bloqueado: true,
            grupos: { select: { aplicaciones: { select: { nivel: true, aplicacion: { select: { nombre: true } } } } } },
          },
        },
      },
      orderBy: [{ apellidos: 'asc' }, { nombre: 'asc' }],
    });
    return personas.map(({ usuario, ...p }) => ({
      ...p,
      tiene_acceso:
        !!usuario &&
        usuario.estado_cuenta &&
        !usuario.bloqueado &&
        usuario.grupos.some((g) => g.aplicaciones.some((a) => a.aplicacion.nombre === 'Inventario' && a.nivel >= 1)),
    }));
  }

  /**
   * Comprueba que las personas elegidas puedan firmar: activas y, si no tienen
   * acceso al módulo, con cédula registrada (la pide la página pública).
   */
  async validarFirmantes(ids: number[]) {
    const personas = new Map((await this.firmantes()).map((p) => [p.id, p]));
    for (const id of ids) {
      const p = personas.get(id);
      if (!p) throw new BadRequestException('Todos los firmantes deben ser personal activo.');
      if (!p.tiene_acceso && !p.cedula_identidad) {
        throw new BadRequestException(
          `${p.nombre} ${p.apellidos} no tiene acceso al módulo ni cédula registrada: no podría firmar.`,
        );
      }
    }
  }

  findAll() {
    return this.prisma.actaEntrega.findMany({ select: SELECT_ACTA, orderBy: { id: 'desc' } });
  }

  async findOne(id: number) {
    const acta = await this.prisma.actaEntrega.findUnique({ where: { id }, select: SELECT_ACTA });
    if (!acta) throw new NotFoundException('Acta no encontrada');
    return acta;
  }

  private async siguienteCodigo(tx: Prisma.TransactionClient) {
    const prefijo = `AER-${new Date().getFullYear()}-`;
    const ultima = await tx.actaEntrega.findFirst({
      where: { codigo: { startsWith: prefijo } },
      orderBy: { codigo: 'desc' },
      select: { codigo: true },
    });
    const n = ultima ? parseInt(ultima.codigo.slice(prefijo.length), 10) + 1 : 1;
    return `${prefijo}${String(n).padStart(4, '0')}`;
  }

  async crear(dto: CreateActaDto, personaId: number | null) {
    const roles = [dto.autoriza_id, dto.entrega_id, dto.recibe_id];
    if (new Set(roles).size !== 3) {
      throw new BadRequestException('Quien autoriza, quien entrega y quien recibe deben ser tres personas distintas.');
    }
    await this.validarFirmantes(roles);

    const ids = dto.detalles.map((d) => d.producto_id);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Hay un producto repetido en el acta.');
    }
    const productos = await this.prisma.producto.findMany({ where: { id: { in: ids } } });
    for (const d of dto.detalles) {
      const p = productos.find((x) => x.id === d.producto_id);
      if (!p || !p.activo) throw new BadRequestException('Uno de los productos no existe o está inactivo.');
      if (Number(p.stock_actual) < d.cantidad) {
        throw new BadRequestException(
          `Stock insuficiente de ${p.nombre}: hay ${Number(p.stock_actual)} y se piden ${d.cantidad}.`,
        );
      }
    }

    const creada = await this.prisma.$transaction(async (tx) =>
      tx.actaEntrega.create({
        data: {
          codigo: await this.siguienteCodigo(tx),
          codigo_verificacion: nuevoCodigoVerificacion(),
          motivo: dto.motivo,
          destino: dto.destino,
          autoriza_id: dto.autoriza_id,
          entrega_id: dto.entrega_id,
          recibe_id: dto.recibe_id,
          creada_por_id: personaId,
          detalles: { create: dto.detalles.map((d) => ({ producto_id: d.producto_id, cantidad: d.cantidad })) },
        },
        select: { id: true },
      }),
    );
    return this.findOne(creada.id);
  }

  async obtenerPdf(id: number) {
    const acta = await this.prisma.actaEntrega.findUnique({ where: { id }, select: { codigo: true, pdf: true } });
    if (!acta) throw new NotFoundException('Acta no encontrada');
    if (!acta.pdf) throw new NotFoundException('El acta todavía no tiene un documento firmado');
    return { codigo: acta.codigo, pdf: Buffer.from(acta.pdf) };
  }

  /**
   * Registra la firma que corresponde al paso actual. El PDF llega ya firmado
   * desde el navegador (el .p12 nunca sale del equipo del firmante); aquí se
   * comprueba que:
   *   1. firma la persona asignada a ese paso, con su propia sesión;
   *   2. todas las firmas del PDF son válidas y hay exactamente las esperadas;
   *   3. el documento es el ya firmado más una firma nueva (nada se reescribió).
   * Con la tercera firma se descuenta el stock en la misma transacción.
   */
  async firmar(
    id: number,
    archivo: Express.Multer.File | undefined,
    personaId: number | null,
    /** Presente cuando se firma desde la página pública. */
    porEnlace?: { enlaceId: number },
  ) {
    const acta = await this.prisma.actaEntrega.findUnique({
      where: { id },
      include: { detalles: true, autoriza: PERSONA, entrega: PERSONA, recibe: PERSONA },
    });
    if (!acta) throw new NotFoundException('Acta no encontrada');
    const paso = PASOS[acta.estado];
    if (!paso) throw new BadRequestException('Esta acta ya no admite firmas');
    if (!personaId || acta[paso.campo] !== personaId) {
      throw new ForbiddenException(`En este paso solo puede firmar la persona asignada como "${paso.rol}".`);
    }

    const { pdf, certificado: cert, hash } = comprobarPdfFirmado(archivo, {
      firmasEsperadas: paso.firma,
      anterior: acta.pdf,
    });

    const persona = paso.rol === 'AUTORIZA' ? acta.autoriza : paso.rol === 'ENTREGA' ? acta.entrega : acta.recibe;
    const final = paso.siguiente === 'ENTREGADA';
    const coincide = titularCoincide(cert.titular, persona.apellidos);
    // Sin sesión, el certificado es la prueba de identidad: debe ser el suyo.
    if (porEnlace && !coincide) {
      throw new BadRequestException(
        `El certificado (${cert.titular}) no corresponde a ${persona.nombre} ${persona.apellidos}.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      // El filtro por estado evita registrar dos veces el mismo paso.
      const avance = await tx.actaEntrega.updateMany({
        where: { id, estado: acta.estado },
        data: { estado: paso.siguiente, pdf, ...(final ? { fecha_entrega: new Date() } : {}) },
      });
      if (avance.count === 0) {
        throw new ConflictException('El acta cambió mientras firmaba. Vuelva a abrirla.');
      }
      if (porEnlace) {
        // Un solo uso: si otra petición ya lo consumió, se deshace todo.
        const usado = await tx.enlaceFirma.updateMany({
          where: { id: porEnlace.enlaceId, usado_en: null, revocado_en: null },
          data: { usado_en: new Date() },
        });
        if (usado.count === 0) throw new ConflictException('El enlace ya no es válido.');
      }
      await tx.actaEntregaFirma.create({
        data: {
          acta_id: id,
          rol: paso.rol,
          persona_id: personaId,
          titular_certificado: cert.titular,
          emisor: cert.emisor,
          numero_serie: cert.numeroSerie,
          titular_coincide: coincide,
          por_enlace: !!porEnlace,
          hash_pdf: hash,
        },
      });
      if (!final) return;

      for (const d of acta.detalles) {
        const cantidad = Number(d.cantidad);
        const producto = await tx.producto.findUniqueOrThrow({ where: { id: d.producto_id } });
        if (!producto.activo) {
          throw new BadRequestException(`El producto ${producto.nombre} está inactivo.`);
        }
        const descontado = await tx.producto.updateMany({
          where: { id: d.producto_id, stock_actual: { gte: cantidad } },
          data: { stock_actual: { decrement: cantidad }, fecha_ultimo_mov: new Date() },
        });
        if (descontado.count === 0) {
          throw new BadRequestException(
            `No se puede completar la entrega: stock insuficiente de ${producto.nombre} (hay ${Number(producto.stock_actual)}).`,
          );
        }
        const despues = await tx.producto.findUniqueOrThrow({ where: { id: d.producto_id } });
        const posterior = Number(despues.stock_actual);
        await tx.movimientoInventario.create({
          data: {
            producto_id: d.producto_id,
            tipo: 'SALIDA',
            motivo: acta.motivo,
            cantidad,
            stock_anterior: posterior + cantidad,
            stock_posterior: posterior,
            descripcion: `Acta ${acta.codigo} — ${acta.destino}`,
            registrado_por_id: personaId,
            acta_id: id,
          },
        });
      }
    });

    return this.findOne(id);
  }

  /** Anula un acta aún no entregada (no hay stock que devolver). */
  async anular(id: number, motivo: string) {
    const cambio = await this.prisma.actaEntrega.updateMany({
      where: { id, estado: { in: ['PENDIENTE_AUTORIZACION', 'PENDIENTE_ENTREGA', 'PENDIENTE_RECEPCION'] } },
      data: { estado: 'ANULADA', anulada_motivo: motivo, anulada_en: new Date() },
    });
    if (cambio.count === 0) {
      await this.findOne(id);
      throw new BadRequestException('Solo se puede anular un acta que aún no fue entregada ni anulada.');
    }
    return this.findOne(id);
  }

  /**
   * Elimina un acta que no llegó a entregarse: no descontó stock, así que no
   * hay nada que revertir. Una acta ENTREGADA es el respaldo de una salida de
   * inventario y se conserva.
   */
  async eliminar(id: number) {
    const acta = await this.prisma.actaEntrega.findUnique({ where: { id }, select: { id: true, codigo: true, estado: true } });
    if (!acta) throw new NotFoundException('Acta no encontrada');
    if (acta.estado === 'ENTREGADA') {
      throw new BadRequestException('Un acta entregada no se puede eliminar: respalda una salida de inventario.');
    }
    // Detalles, firmas y enlaces se eliminan en cascada.
    await this.prisma.actaEntrega.delete({ where: { id } });
    return { eliminada: true, codigo: acta.codigo };
  }
}
