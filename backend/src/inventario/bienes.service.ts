import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EstadoBien, EstadoPrestamo, Prisma, RolFirmaActa } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ActasService } from './actas.service';
import { PREFIJO_BIEN, conCodigoUnico, siguienteCodigo } from './codigos';
import {
  PERSONA_FIRMANTE as PERSONA,
  comprobarPdfFirmado,
  nuevoCodigoVerificacion,
  titularCoincide,
} from './firma-acta';
import {
  CerrarSinDevolucionDto,
  CreateBienDto,
  CreatePrestamoDto,
  DevolucionDto,
  InformeDto,
  UpdateBienDto,
} from './dto/bien.dto';

/** Orden obligatorio de las firmas del acta de préstamo. */
const PASOS: Partial<
  Record<EstadoPrestamo, { rol: RolFirmaActa; campo: 'autoriza_id' | 'entrega_id' | 'recibe_id'; firma: number; siguiente: EstadoPrestamo }>
> = {
  PENDIENTE_AUTORIZACION: { rol: 'AUTORIZA', campo: 'autoriza_id', firma: 1, siguiente: 'PENDIENTE_ENTREGA' },
  PENDIENTE_ENTREGA: { rol: 'ENTREGA', campo: 'entrega_id', firma: 2, siguiente: 'PENDIENTE_RECEPCION' },
  PENDIENTE_RECEPCION: { rol: 'RECIBE', campo: 'recibe_id', firma: 3, siguiente: 'PRESTADO' },
};

const SIN_ENTREGAR: EstadoPrestamo[] = ['PENDIENTE_AUTORIZACION', 'PENDIENTE_ENTREGA', 'PENDIENTE_RECEPCION'];

// Todo menos los bytes de los PDF, que viajan por sus propios endpoints.
const SELECT_PRESTAMO = {
  id: true,
  codigo: true,
  codigo_verificacion: true,
  estado: true,
  destino: true,
  condicion_entrega: true,
  autoriza_id: true,
  entrega_id: true,
  recibe_id: true,
  tecnico_id: true,
  autoriza: PERSONA,
  entrega: PERSONA,
  recibe: PERSONA,
  tecnico: PERSONA,
  fecha_entrega: true,
  fecha_devolucion: true,
  observacion_devolucion: true,
  fecha_cierre: true,
  motivo_cierre: true,
  createdAt: true,
  bien: true,
  firmas: {
    select: { rol: true, persona_id: true, titular_certificado: true, titular_coincide: true, por_enlace: true, firmado_en: true },
    orderBy: { id: 'asc' },
  },
  informes: {
    select: {
      id: true,
      dictamen: true,
      estado_fisico: true,
      funcionamiento: true,
      accesorios_completos: true,
      serie_coincide: true,
      observaciones: true,
      titular_certificado: true,
      titular_coincide: true,
      resolucion: true,
      comentario: true,
      resuelto_en: true,
      createdAt: true,
      tecnico: PERSONA,
      resuelto_por: PERSONA,
    },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.PrestamoBienSelect;

@Injectable()
export class BienesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly actas: ActasService,
  ) {}

  // ---------------------------------------------------------------------------
  // Bienes
  // ---------------------------------------------------------------------------

  /** Cada bien con su préstamo vigente (quién lo tiene), si lo hay. */
  findBienes() {
    return this.prisma.bien.findMany({
      orderBy: { nombre: 'asc' },
      include: {
        prestamos: {
          where: { estado: { notIn: ['CERRADO', 'ANULADO'] } },
          select: { id: true, codigo: true, estado: true, recibe: PERSONA },
        },
      },
    });
  }

  async findBien(id: number) {
    const bien = await this.prisma.bien.findUnique({
      where: { id },
      include: {
        prestamos: {
          select: {
            id: true, codigo: true, estado: true, destino: true, createdAt: true,
            fecha_entrega: true, fecha_cierre: true, recibe: PERSONA,
          },
          orderBy: { id: 'desc' },
        },
      },
    });
    if (!bien) throw new NotFoundException('Bien no encontrado');
    return bien;
  }

  private async generarCodigoBien(db: Prisma.TransactionClient) {
    const existentes = await db.bien.findMany({
      where: { codigo: { startsWith: PREFIJO_BIEN, mode: 'insensitive' } },
      select: { codigo: true },
    });
    return siguienteCodigo(PREFIJO_BIEN, existentes.map((b) => b.codigo));
  }

  /** Código que tomaría el siguiente bien. */
  async siguienteCodigoBien() {
    return { codigo: await this.generarCodigoBien(this.prisma) };
  }

  crearBien(dto: CreateBienDto) {
    return conCodigoUnico(() =>
      this.prisma.$transaction(async (tx) =>
        tx.bien.create({ data: { ...dto, codigo: await this.generarCodigoBien(tx) } }),
      ),
    );
  }

  async actualizarBien(id: number, dto: UpdateBienDto) {
    const bien = await this.findBien(id);
    if (bien.estado === 'DE_BAJA') throw new BadRequestException('Un bien dado de baja no se edita');
    return this.prisma.bien.update({ where: { id }, data: { ...dto } });
  }

  // ---------------------------------------------------------------------------
  // Préstamos
  // ---------------------------------------------------------------------------

  findPrestamos() {
    return this.prisma.prestamoBien.findMany({ select: SELECT_PRESTAMO, orderBy: { id: 'desc' } });
  }

  async findPrestamo(id: number) {
    const p = await this.prisma.prestamoBien.findUnique({ where: { id }, select: SELECT_PRESTAMO });
    if (!p) throw new NotFoundException('Préstamo no encontrado');
    return p;
  }

  private async siguienteCodigo(tx: Prisma.TransactionClient) {
    const prefijo = `APB-${new Date().getFullYear()}-`;
    const ultimo = await tx.prestamoBien.findFirst({
      where: { codigo: { startsWith: prefijo } },
      orderBy: { codigo: 'desc' },
      select: { codigo: true },
    });
    const n = ultimo ? parseInt(ultimo.codigo.slice(prefijo.length), 10) + 1 : 1;
    return `${prefijo}${String(n).padStart(4, '0')}`;
  }

  /** Cambia el estado del bien solo si está en uno de los esperados. */
  private async moverBien(tx: Prisma.TransactionClient, id: number, desde: EstadoBien[], a: EstadoBien) {
    const r = await tx.bien.updateMany({ where: { id, estado: { in: desde } }, data: { estado: a } });
    if (r.count === 0) throw new ConflictException('El bien cambió de estado. Vuelva a cargar la página.');
  }

  /** Cambia el préstamo solo si sigue en el estado que se leyó. */
  private async moverPrestamo(
    tx: Prisma.TransactionClient,
    id: number,
    desde: EstadoPrestamo,
    data: Prisma.PrestamoBienUncheckedUpdateManyInput,
  ) {
    const r = await tx.prestamoBien.updateMany({ where: { id, estado: desde }, data });
    if (r.count === 0) throw new ConflictException('El préstamo cambió. Vuelva a abrirlo.');
  }

  async crearPrestamo(dto: CreatePrestamoDto) {
    const roles = [dto.autoriza_id, dto.entrega_id, dto.recibe_id];
    if (new Set(roles).size !== 3) {
      throw new BadRequestException('Quien autoriza, quien entrega y quien recibe deben ser tres personas distintas.');
    }
    await this.actas.validarFirmantes(roles);
    const bien = await this.prisma.bien.findUnique({ where: { id: dto.bien_id } });
    if (!bien) throw new BadRequestException('El bien no existe');
    if (bien.estado !== 'EN_BODEGA') {
      throw new BadRequestException('Solo se puede prestar un bien que está en bodega.');
    }
    const creado = await this.prisma.$transaction(async (tx) => {
      await this.moverBien(tx, dto.bien_id, ['EN_BODEGA'], 'RESERVADO');
      return tx.prestamoBien.create({
        data: {
          ...dto,
          codigo: await this.siguienteCodigo(tx),
          codigo_verificacion: nuevoCodigoVerificacion(),
        },
        select: { id: true },
      });
    });
    return this.findPrestamo(creado.id);
  }

  async obtenerPdf(id: number) {
    const p = await this.prisma.prestamoBien.findUnique({ where: { id }, select: { codigo: true, pdf: true } });
    if (!p?.pdf) throw new NotFoundException('El préstamo todavía no tiene un documento firmado');
    return { nombre: p.codigo, pdf: Buffer.from(p.pdf) };
  }

  async firmar(
    id: number,
    archivo: Express.Multer.File | undefined,
    personaId: number | null,
    /** Presente cuando se firma desde la página pública. */
    porEnlace?: { enlaceId: number },
  ) {
    const prestamo = await this.prisma.prestamoBien.findUnique({
      where: { id },
      include: { autoriza: PERSONA, entrega: PERSONA, recibe: PERSONA },
    });
    if (!prestamo) throw new NotFoundException('Préstamo no encontrado');
    const paso = PASOS[prestamo.estado];
    if (!paso) throw new BadRequestException('Esta acta ya no admite firmas');
    if (!personaId || prestamo[paso.campo] !== personaId) {
      throw new ForbiddenException(`En este paso solo puede firmar la persona asignada como "${paso.rol}".`);
    }
    const { pdf, certificado, hash } = comprobarPdfFirmado(archivo, {
      firmasEsperadas: paso.firma,
      anterior: prestamo.pdf,
    });
    const persona = paso.rol === 'AUTORIZA' ? prestamo.autoriza : paso.rol === 'ENTREGA' ? prestamo.entrega : prestamo.recibe;
    const entregado = paso.siguiente === 'PRESTADO';
    const coincide = titularCoincide(certificado.titular, persona.apellidos);
    // Sin sesión, el certificado es la prueba de identidad: debe ser el suyo.
    if (porEnlace && !coincide) {
      throw new BadRequestException(
        `El certificado (${certificado.titular}) no corresponde a ${persona.nombre} ${persona.apellidos}.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await this.moverPrestamo(tx, id, prestamo.estado, {
        estado: paso.siguiente,
        pdf,
        ...(entregado ? { fecha_entrega: new Date() } : {}),
      });
      if (porEnlace) {
        const usado = await tx.enlaceFirma.updateMany({
          where: { id: porEnlace.enlaceId, usado_en: null, revocado_en: null },
          data: { usado_en: new Date() },
        });
        if (usado.count === 0) throw new ConflictException('El enlace ya no es válido.');
      }
      await tx.prestamoFirma.create({
        data: {
          prestamo_id: id,
          rol: paso.rol,
          persona_id: personaId,
          titular_certificado: certificado.titular,
          emisor: certificado.emisor,
          numero_serie: certificado.numeroSerie,
          titular_coincide: coincide,
          por_enlace: !!porEnlace,
          hash_pdf: hash,
        },
      });
      if (entregado) await this.moverBien(tx, prestamo.bien_id, ['RESERVADO'], 'PRESTADO');
    });
    return this.findPrestamo(id);
  }

  /** Anula un préstamo que aún no se entregó; el bien vuelve a bodega. */
  async anular(id: number, motivo: string) {
    const p = await this.findPrestamo(id);
    if (!SIN_ENTREGAR.includes(p.estado)) {
      throw new BadRequestException('Solo se puede anular un préstamo que aún no se entregó.');
    }
    await this.prisma.$transaction(async (tx) => {
      await this.moverPrestamo(tx, id, p.estado, { estado: 'ANULADO', motivo_cierre: motivo, fecha_cierre: new Date() });
      await this.moverBien(tx, p.bien.id, ['RESERVADO'], 'EN_BODEGA');
    });
    return this.findPrestamo(id);
  }

  // ---------------------------------------------------------------------------
  // Devolución e informe técnico
  // ---------------------------------------------------------------------------

  /**
   * Registra la devolución (o envía a nueva revisión un bien retenido) y
   * asigna el técnico. El bien no queda disponible hasta aceptar su informe.
   */
  async devolver(id: number, dto: DevolucionDto) {
    const p = await this.findPrestamo(id);
    if (p.estado !== 'PRESTADO' && p.estado !== 'RETENIDO') {
      throw new BadRequestException('Solo se registra la devolución de un bien prestado o retenido.');
    }
    if (dto.tecnico_id === p.recibe_id) {
      throw new BadRequestException('El técnico que revisa no puede ser quien tiene el bien a su cargo.');
    }
    // El técnico sube su informe dentro del sistema: sí necesita acceso.
    if (!(await this.actas.firmantes()).some((x) => x.id === dto.tecnico_id && x.tiene_acceso)) {
      throw new BadRequestException('El técnico debe estar activo, tener usuario y acceso al módulo Inventario.');
    }
    await this.prisma.$transaction(async (tx) => {
      await this.moverPrestamo(tx, id, p.estado, {
        estado: 'EN_REVISION',
        tecnico_id: dto.tecnico_id,
        observacion_devolucion: dto.observacion,
        ...(p.fecha_devolucion ? {} : { fecha_devolucion: new Date() }),
      });
      await this.moverBien(tx, p.bien.id, ['PRESTADO', 'RETENIDO'], 'EN_REVISION');
    });
    return this.findPrestamo(id);
  }

  /** El técnico asignado sube su informe, en PDF firmado electrónicamente. */
  async subirInforme(
    id: number,
    dto: InformeDto,
    archivo: Express.Multer.File | undefined,
    personaId: number | null,
  ) {
    const p = await this.findPrestamo(id);
    if (p.estado !== 'EN_REVISION') throw new BadRequestException('Este préstamo no espera un informe técnico.');
    if (!personaId || p.tecnico_id !== personaId) {
      throw new ForbiddenException('Solo el técnico asignado puede subir el informe.');
    }
    if (p.informes.some((i) => i.resolucion === 'PENDIENTE')) {
      throw new BadRequestException('Ya hay un informe pendiente de revisión.');
    }
    if (dto.dictamen === 'BUENAS_CONDICIONES' && (!dto.accesorios_completos || !dto.serie_coincide)) {
      throw new BadRequestException(
        'No puede dictaminar "buenas condiciones" si faltan accesorios o el número de serie no coincide.',
      );
    }
    const { pdf, certificado } = comprobarPdfFirmado(archivo);
    await this.prisma.informeBien.create({
      data: {
        ...dto,
        prestamo_id: id,
        tecnico_id: personaId,
        pdf,
        titular_certificado: certificado.titular,
        titular_coincide: titularCoincide(certificado.titular, p.tecnico!.apellidos),
      },
    });
    return this.findPrestamo(id);
  }

  async obtenerPdfInforme(id: number, informeId: number) {
    const i = await this.prisma.informeBien.findFirst({
      where: { id: informeId, prestamo_id: id },
      select: { pdf: true, prestamo: { select: { codigo: true } } },
    });
    if (!i) throw new NotFoundException('Informe no encontrado');
    return { nombre: `Informe-${i.prestamo.codigo}-${informeId}`, pdf: Buffer.from(i.pdf) };
  }

  /** Informe pendiente que `personaId` puede resolver. */
  private async informeParaResolver(id: number, informeId: number, personaId: number | null) {
    const p = await this.findPrestamo(id);
    const informe = p.informes.find((i) => i.id === informeId);
    if (!informe) throw new NotFoundException('Informe no encontrado');
    if (p.estado !== 'EN_REVISION' || informe.resolucion !== 'PENDIENTE') {
      throw new BadRequestException('Este informe ya fue resuelto.');
    }
    if (personaId && informe.tecnico.id === personaId) {
      throw new ForbiddenException('Quien elaboró el informe no puede aceptarlo ni rechazarlo.');
    }
    if (personaId && p.recibe_id === personaId) {
      throw new ForbiddenException('Quien tenía el bien a su cargo no puede resolver su propio informe.');
    }
    return { p, informe };
  }

  /**
   * Acepta el informe. En buenas condiciones: el bien vuelve a bodega y se
   * cierra la custodia. En cualquier otro caso queda retenido y el préstamo
   * sigue abierto.
   */
  async aceptarInforme(id: number, informeId: number, personaId: number | null) {
    const { p, informe } = await this.informeParaResolver(id, informeId, personaId);
    const conforme = informe.dictamen === 'BUENAS_CONDICIONES';
    await this.prisma.$transaction(async (tx) => {
      await this.moverPrestamo(tx, id, 'EN_REVISION', conforme
        ? { estado: 'CERRADO', fecha_cierre: new Date() }
        : { estado: 'RETENIDO' });
      await this.moverBien(tx, p.bien.id, ['EN_REVISION'], conforme ? 'EN_BODEGA' : 'RETENIDO');
      await tx.informeBien.update({
        where: { id: informeId },
        data: { resolucion: 'ACEPTADO', resuelto_por_id: personaId, resuelto_en: new Date() },
      });
    });
    return this.findPrestamo(id);
  }

  /** Devuelve el informe al técnico para que lo corrija. */
  async rechazarInforme(id: number, informeId: number, comentario: string, personaId: number | null) {
    await this.informeParaResolver(id, informeId, personaId);
    const r = await this.prisma.informeBien.updateMany({
      where: { id: informeId, resolucion: 'PENDIENTE' },
      data: { resolucion: 'RECHAZADO', comentario, resuelto_por_id: personaId, resuelto_en: new Date() },
    });
    if (r.count === 0) throw new ConflictException('El informe cambió. Vuelva a abrirlo.');
    return this.findPrestamo(id);
  }

  /** Un bien retenido que no volverá a bodega: baja o reposición. */
  async cerrarSinDevolucion(id: number, dto: CerrarSinDevolucionDto) {
    const p = await this.findPrestamo(id);
    if (p.estado !== 'RETENIDO') {
      throw new BadRequestException('Solo se cierra así un préstamo con el bien retenido.');
    }
    const etiqueta = dto.resultado === 'BAJA' ? 'Baja' : 'Reposición';
    await this.prisma.$transaction(async (tx) => {
      await this.moverPrestamo(tx, id, 'RETENIDO', {
        estado: 'CERRADO',
        fecha_cierre: new Date(),
        motivo_cierre: `${etiqueta}: ${dto.comentario}`,
      });
      await this.moverBien(tx, p.bien.id, ['RETENIDO'], 'DE_BAJA');
    });
    return this.findPrestamo(id);
  }
}
