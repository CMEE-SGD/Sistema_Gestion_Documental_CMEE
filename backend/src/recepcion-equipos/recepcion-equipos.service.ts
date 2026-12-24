import { repartirComprobante } from '../facturacion/repartir-comprobante';
import { datosFaltantes } from '../common/helpers/datos-cliente';
import { equiposPendientes, validarEquiposDeLaProforma } from './equipos-proforma';
import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOrdenTrabajoDto } from './dto/create-orden-trabajo.dto';
import { UpdateOrdenTrabajoDto } from './dto/update-orden-trabajo.dto';
import { AsignarTecnicoDto } from './dto/asignar-tecnico.dto';
import { TransicionEstadoDto } from './dto/transicion-estado.dto';
import { EntregarOrdenDto } from './dto/entregar-orden.dto';
import { CambiarFaseAdminDto } from './dto/cambiar-fase-admin.dto';
import { EstadoRecepcion, Prisma } from '@prisma/client';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import {
  notificarResponsablesEquipo,
  resolverDestinatarios,
} from '../common/helpers/notificar-responsables-equipo';
import { RegistrarFechasCalibracionDto } from './dto/registrar-fechas-calibracion.dto';
import { GuardarNotaEntregaDto } from './dto/guardar-nota-entrega.dto';
import { decodificarNombreArchivo } from '../common/helpers/encoding';
import { borrarArchivosFoto, exigirFotos } from './fotos';

/** Lo que aparece en el PDF de la orden, para saber si una edición lo cambia. */
function huellaImpresa(orden: any): string {
  const tomar = (o: any, campos: string[]) => campos.map((c) => o?.[c] ?? null);
  return JSON.stringify([
    tomar(orden, [
      'cliente_id', 'recibe_responsable_id', 'fecha_ingreso', 'n_proforma', 'observaciones',
      'forma_ingreso', 'ingreso_empresa', 'ingreso_guia', 'tiempo_entrega_estimado',
      'firma_cliente_nombre', 'firma_cliente_ci', 'firma_cmee_nombre', 'firma_cmee_ci',
    ]),
    [...(orden?.equipos ?? [])]
      .sort((a, b) => a.id - b.id)
      .map((e) =>
        tomar(e, [
          'id', 'equipo_descripcion', 'marca', 'modelo', 'codigo_serie', 'codigo_cmee',
          'accesorios', 'requerimientos_calibracion', 'tipo_requerimiento', 'laboratorio_id',
        ]),
      ),
  ]);
}

// El filtro de `equipos` va DENTRO del include (no solo en el `where` de la
// orden) porque una orden puede agrupar equipos de varios laboratorios —
// que la orden "califique" para un OBT (porque tiene AL MENOS un equipo de
// su laboratorio) no significa que deba ver los equipos de OTROS
// laboratorios que comparten esa misma orden. Sin este filtro anidado, la
// cabecera compartida terminaba filtrando el detalle completo a cualquiera
// con un equipo en la orden.
function construirOrdenInclude(equipoWhere?: object) {
  return {
    cliente: {
      select: {
        id: true,
        nombre: true,
        ruc: true,
        representante: true,
        direccion: true,
        telefono: true,
        email: true,
        tipo: true,
        activo: true,
      },
    },
    equipos: {
      where: equipoWhere,
      include: {
        laboratorio: {
          select: { id: true, nombre: true, responsable_id: true },
        },
        sub_area: { select: { id: true, nombre: true } },
        tecnico: { select: { id: true, nombre: true, apellidos: true } },
        certificados: { select: { id: true } },
        fotos: {
          select: { id: true, archivo: true, nombre_original: true },
          orderBy: { id: 'asc' as const },
        },
        equipo_principal: {
          select: {
            id: true,
            laboratorio: { select: { id: true, nombre: true } },
            equipos_adicionales: {
              select: { id: true, laboratorio: { select: { id: true, nombre: true } } },
            },
          },
        },
        equipos_adicionales: {
          select: { id: true, laboratorio: { select: { id: true, nombre: true } } },
        },
        historial_estado: {
          select: {
            id: true,
            estado_anterior: true,
            estado_nuevo: true,
            accion: true,
            observaciones: true,
            createdAt: true,
            realizado_por_id: true,
          },
          orderBy: { id: 'desc' as const },
          take: 5,
        },
        servicio: {
          select: { id: true, nombre: true, magnitud: true, laboratorio_id: true },
        },
      },
      orderBy: { id: 'asc' as const },
    },
    // Quien recibió la orden en el CMEE: firma "RECIBE CONFORME CMEE" del PDF
    // de la orden de trabajo cuando no se escribió otro nombre.
    recibe_responsable: {
      select: { id: true, nombre: true, apellidos: true, cedula_identidad: true },
    },
  };
}

const EQUIPO_INCLUDE = {
  laboratorio: { select: { id: true, nombre: true, responsable_id: true } },
  sub_area: { select: { id: true, nombre: true } },
  tecnico: { select: { id: true, nombre: true, apellidos: true } },
  certificados: { select: { id: true } },
  equipo_principal: {
    select: {
      id: true,
      laboratorio: { select: { id: true, nombre: true } },
      equipos_adicionales: {
        select: { id: true, laboratorio: { select: { id: true, nombre: true } } },
      },
    },
  },
  equipos_adicionales: {
    select: { id: true, laboratorio: { select: { id: true, nombre: true } } },
  },
  historial_estado: {
    select: {
      id: true,
      estado_anterior: true,
      estado_nuevo: true,
      accion: true,
      observaciones: true,
      createdAt: true,
      realizado_por_id: true,
    },
    orderBy: { id: 'desc' as const },
    take: 5,
  },
  servicio: {
    select: { id: true, nombre: true, magnitud: true, laboratorio_id: true },
  },
  orden_trabajo: {
    select: {
      id: true,
      orden_trabajo_fisica: true,
      cliente: {
        select: {
          id: true,
          nombre: true,
          ruc: true,
          representante: true,
          direccion: true,
          telefono: true,
          email: true,
          tipo: true,
          activo: true,
        },
      },
    },
  },
};

function toDate(value?: string): Date | undefined {
  return value ? new Date(value) : undefined;
}

function normalizePuesto(str: string) {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function resolveOrdenWhere(
  puesto: string,
  personaId: number | null,
  labId: number | null,
  isGod?: boolean,
): object | undefined {
  if (isGod) return undefined;

  const n = normalizePuesto(puesto);

  if (n.includes('jefe') || n.includes('director')) return undefined;

  if (n.includes('observador'))
    return labId
      ? { equipos: { some: { laboratorio_id: labId } } }
      : undefined;

  if (n.includes('tecnico'))
    return personaId
      ? { equipos: { some: { tecnico_id: personaId } } }
      : undefined;

  return undefined;
}

// Mismo criterio que resolveOrdenWhere, pero para filtrar CUÁLES equipos
// dentro de una orden ya calificada se incluyen en la respuesta (ver
// construirOrdenInclude). undefined = sin filtro, se ven todos los equipos
// de la orden (jefe/director, con visión de todos los laboratorios).
function resolveEquipoWhere(
  puesto: string,
  personaId: number | null,
  labId: number | null,
  isGod?: boolean,
): object | undefined {
  if (isGod) return undefined;

  const n = normalizePuesto(puesto);

  if (n.includes('jefe') || n.includes('director')) return undefined;

  if (n.includes('observador')) return labId ? { laboratorio_id: labId } : undefined;

  if (n.includes('tecnico')) return personaId ? { tecnico_id: personaId } : undefined;

  return undefined;
}

// --- Vistas de la lista: en curso / archivadas -----------------------------
// "Archivado" NO es un dato aparte: es un equipo cuyo flujo ya terminó
// (FINALIZADO, el único estado terminal). Así el dashboard y los reportes —que
// cuentan FINALIZADO directo en la base— no cambian, y si el administrador
// devuelve un equipo a una fase anterior ("Cambiar fase") vuelve solo a la
// bandeja, sin tener que "desarchivarlo".
//   activas    → todo lo que NO es FINALIZADO (la bandeja de trabajo).
//   archivadas → solo lo FINALIZADO.
//   todas      → sin filtro. Es el comportamiento de siempre y el valor por
//                defecto, para no cambiar lo que ya consumen otras pantallas
//                (p. ej. la pestaña "Órdenes") ni las pestañas del navegador
//                que se quedaron con una versión vieja del frontend.
export type VistaRecepcion = 'todas' | 'activas' | 'archivadas';

export function parseVista(valor?: string): VistaRecepcion {
  if (valor === undefined || valor === '') return 'todas';
  if (valor === 'todas' || valor === 'activas' || valor === 'archivadas') {
    return valor;
  }
  throw new BadRequestException(
    "El parámetro 'vista' debe ser 'activas', 'archivadas' o 'todas'.",
  );
}

function resolveVistaWhere(vista: VistaRecepcion): object | undefined {
  if (vista === 'activas') return { estado: { not: EstadoRecepcion.FINALIZADO } };
  if (vista === 'archivadas') return { estado: EstadoRecepcion.FINALIZADO };
  return undefined;
}

// Une el alcance por rol con el filtro de la vista sobre el MISMO equipo: un
// técnico con un equipo suyo archivado y otro ajeno en curso NO debe ver la
// orden en "en curso" por culpa del equipo ajeno.
function conVista(
  equipoWhere: object | undefined,
  vistaWhere: object | undefined,
): object | undefined {
  if (!vistaWhere) return equipoWhere;
  if (!equipoWhere) return vistaWhere;
  return { AND: [equipoWhere, vistaWhere] };
}

@Injectable()
export class RecepcionEquiposService {
  private readonly uploadsRoot = path.resolve(
    __dirname,
    '..',
    '..',
    'uploads',
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificacionesService: NotificacionesService,
  ) {}

  /** Guarda el comprobante de entrega en uploads/entrega/comprobantes/. */
  private guardarComprobante(file: Express.Multer.File, ordenFisica: string) {
    const permitidos = new Set([
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
    ]);
    if (!permitidos.has(file.mimetype)) {
      throw new BadRequestException(
        'El comprobante debe ser un PDF o una imagen (PNG/JPEG/WebP).',
      );
    }
    const dir = path.join(this.uploadsRoot, 'entrega', 'comprobantes');
    fs.mkdirSync(dir, { recursive: true });
    const ext = path.extname(file.originalname || '.bin');
    const seguro = ordenFisica.replace(/[^a-zA-Z0-9-_]/g, '');
    const nombre = `COMP-${seguro}-${Date.now()}${ext}`;
    fs.writeFileSync(path.join(dir, nombre), file.buffer);
    return {
      ruta: `/uploads/entrega/comprobantes/${nombre}`,
      original: decodificarNombreArchivo(file.originalname),
    };
  }

  /**
   * El receptor de la orden registra el comprobante (foto o PDF) y el monto de
   * la orden en la fase "Listo para entrega". Es requisito para pasar a
   * FINALIZADO. Si se reemplaza el comprobante, se borra el archivo anterior
   * (mejor esfuerzo).
   */
  async subirComprobanteOrden(
    ordenId: number,
    file: Express.Multer.File | undefined,
    montoRaw: unknown,
    user: any,
  ) {
    const orden = await this.prisma.ordenTrabajo.findUnique({
      where: { id: ordenId },
      select: {
        id: true,
        orden_trabajo_fisica: true,
        comprobante_ruta: true,
      },
    });
    if (!orden) {
      throw new NotFoundException(`Orden de trabajo ${ordenId} no encontrada`);
    }

    if (!file && !orden.comprobante_ruta) {
      throw new BadRequestException(
        'Adjunte la foto o PDF del comprobante de pago.',
      );
    }

    const monto = Number(montoRaw);
    if (!Number.isFinite(monto) || monto <= 0) {
      throw new BadRequestException('Ingrese un monto válido (mayor a 0).');
    }

    let ruta = orden.comprobante_ruta;
    let nombreOriginal: string | null | undefined;
    if (file) {
      const guardado = this.guardarComprobante(file, orden.orden_trabajo_fisica);
      ruta = guardado.ruta;
      nombreOriginal = guardado.original;
    }

    const actualizada = await this.prisma.ordenTrabajo.update({
      where: { id: ordenId },
      data: {
        comprobante_ruta: ruta,
        ...(file ? { comprobante_nombre: nombreOriginal } : {}),
        monto_comprobante: monto,
        comprobante_subido_por_id: user?.persona_id ?? null,
        comprobante_subido_at: new Date(),
      },
      select: {
        id: true,
        comprobante_ruta: true,
        comprobante_nombre: true,
        monto_comprobante: true,
        comprobante_subido_at: true,
      },
    });

    // Si la orden ya está facturada (pago posterior de una orden a crédito),
    // sus facturas reciben el comprobante y lo cuentan como cobro.
    await repartirComprobante(this.prisma, ordenId);

    if (file && orden.comprobante_ruta && orden.comprobante_ruta !== ruta) {
      try {
        const abs = path.join(
          this.uploadsRoot,
          orden.comprobante_ruta.replace(/^\/uploads\//, ''),
        );
        fs.rmSync(abs, { force: true });
      } catch {
        /* mejor esfuerzo */
      }
    }

    return actualizada;
  }

  /** Personas con acceso a la aplicación 'Gestion Financiera' (nivel ≥ 1). */
  private async personasFinanciero(): Promise<number[]> {
    const usuarios = await this.prisma.usuario.findMany({
      where: {
        estado_cuenta: true,
        bloqueado: false,
        grupos: {
          some: {
            aplicaciones: {
              some: {
                nivel: { gte: 1 },
                aplicacion: { nombre: 'Gestion Financiera' },
              },
            },
          },
        },
      },
      select: { persona_id: true },
    });
    return [...new Set(usuarios.map((u) => u.persona_id))];
  }

  /**
   * Notifica una sola vez a Financiero que la orden quedó completa (todos sus
   * equipos FINALIZADO) y lista para facturar. Nunca lanza: un fallo al
   * notificar no debe revertir la transición de estado.
   */
  private async notificarOrdenListaFacturar(ordenId: number) {
    try {
      const orden = await this.prisma.ordenTrabajo.findUnique({
        where: { id: ordenId },
        select: {
          id: true,
          orden_trabajo_fisica: true,
          notificado_facturacion: true,
          monto_comprobante: true,
          condicion_pago: true,
          monto_sin_iva: true,
          cliente: { select: { nombre: true } },
          equipos: { select: { estado: true } },
        },
      });
      if (!orden || orden.notificado_facturacion) return;

      const completa =
        orden.equipos.length > 0 &&
        orden.equipos.every(
          (e) => e.estado === EstadoRecepcion.FINALIZADO,
        );
      if (!completa) return;

      await this.prisma.ordenTrabajo.update({
        where: { id: ordenId },
        data: { notificado_facturacion: true },
      });

      const monto = Number(orden.monto_comprobante ?? 0);
      const sinIva = Number(orden.monto_sin_iva ?? 0);
      const detalle =
        orden.condicion_pago === 'CREDITO'
          ? `Pago pendiente (crédito): monto sin IVA USD ${sinIva.toFixed(2)}; el comprobante se registrará cuando el cliente pague.`
          : `Comprobante y monto${monto > 0 ? ` (USD ${monto.toFixed(2)})` : ''} registrados.`;
      const mensaje = `La orden #${orden.orden_trabajo_fisica} de ${
        orden.cliente?.nombre ?? 'su cliente'
      } está lista para facturar: todos sus equipos fueron entregados. ${detalle}`;

      for (const personaId of await this.personasFinanciero()) {
        await this.notificacionesService.crear(
          'orden_lista_facturar',
          mensaje,
          personaId,
          orden.id,
        );
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(
        '[notificaciones] No se pudo notificar a financiero:',
        error,
      );
    }
  }

  /**
   * RF-14: no se crea una orden para un cliente con datos incompletos, porque
   * con esos datos se emiten la proforma, el certificado y la factura.
   */
  private async validarDatosCliente(clienteId: number) {
    const cliente = await this.prisma.clienteInstitucional.findUnique({
      where: { id: clienteId },
      select: { nombre: true, ruc: true, email: true, direccion: true, telefono: true, representante: true },
    });
    if (!cliente) {
      throw new BadRequestException('El cliente seleccionado no existe.');
    }
    const faltan = datosFaltantes(cliente);
    if (faltan.length > 0) {
      throw new BadRequestException(
        `El cliente "${cliente.nombre}" tiene datos incompletos: falta ${faltan.join(', ')}. Complételos en Administrativo → Clientes antes de crear la orden.`,
      );
    }
  }

  /**
   * RF-28: siguiente número de orden del año, OT-AAAA-NNNN. La numeración
   * empieza desde 1 cada año; el año va en el número para que no se repita.
   * El año es el de Ecuador (America/Guayaquil), no el del servidor. Las
   * órdenes anteriores conservan su número (no empiezan con "OT-").
   */
  private async siguienteNumeroOrden(
    tx: Pick<PrismaService, 'ordenTrabajo'> = this.prisma,
  ): Promise<string> {
    const anio = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Guayaquil',
      year: 'numeric',
    }).format(new Date());
    const prefijo = `OT-${anio}-`;
    const existentes = await tx.ordenTrabajo.findMany({
      where: { orden_trabajo_fisica: { startsWith: prefijo } },
      select: { orden_trabajo_fisica: true },
    });
    // Se compara como número (no como texto) por si un año pasa de 9999.
    const mayor = existentes.reduce((max, o) => {
      const n = Number(o.orden_trabajo_fisica.slice(prefijo.length));
      return Number.isFinite(n) && n > max ? n : max;
    }, 0);
    return `${prefijo}${String(mayor + 1).padStart(4, '0')}`;
  }

  async create(dto: CreateOrdenTrabajoDto) {
    await this.validarDatosCliente(dto.cliente_id);
    // RF-01 / RF-12: toda OT nace de una proforma firmada del mismo cliente.
    if (dto.proforma_id == null) {
      throw new BadRequestException(
        'La orden de trabajo debe crearse desde una proforma. Seleccione la proforma firmada del cliente.',
      );
    }
    await this.validarProformaParaOrden(dto.proforma_id, dto.cliente_id);
    await validarEquiposDeLaProforma(
      this.prisma,
      dto.proforma_id,
      dto.equipos.filter((e) => e.equipo_principal_indice == null),
    );

    const { equipos, proforma_id, orden_trabajo_fisica: _numeroIgnorado, ...header } = dto;
    const proformaSync = await this.resolverProformaSync(proforma_id);

    await this.validarSubAreasDeEquipos(equipos);
    this.validarEnlacesDeEquipos(equipos);
    // RF-16: cada equipo físico entra con fotos (las filas "en otro
    // laboratorio" son el mismo equipo, no repiten fotos).
    for (const equipo of equipos) {
      if (equipo.equipo_principal_indice == null) {
        exigirFotos(new Set(equipo.foto_ids).size, equipo.equipo_descripcion);
      }
    }
    await this.validarFotosNuevas(equipos.flatMap((e) => e.foto_ids ?? []));

    // Si dos personas guardan a la vez y les toca el mismo número, la base lo
    // rechaza por duplicado y se reintenta con el siguiente.
    for (let intento = 1; ; intento++) {
    try {
      const orden = await this.prisma.$transaction(async (tx) => {
        const numero = await this.siguienteNumeroOrden(tx);
        const creada = await tx.ordenTrabajo.create({
          data: {
            ...header,
            orden_trabajo_fisica: numero,
            ...proformaSync,
            fecha_ingreso: toDate(dto.fecha_ingreso),
            equipos: {
              create: equipos.map((equipo) => {
                // `equipo_principal_indice` solo sirve para enlazar (abajo).
                const { equipo_principal_indice: _ignorado, foto_ids: _fotos, ...datos } = equipo;
                return {
                  ...datos,
                  fecha_ingreso_laboratorio: toDate(datos.fecha_ingreso_laboratorio),
                };
              }),
            },
          },
          include: { equipos: { select: { id: true }, orderBy: { id: 'asc' as const } } },
        });

        for (let i = 0; i < equipos.length; i++) {
          await this.asignarFotos(tx, creada.equipos[i].id, equipos[i].foto_ids);
        }

        // Las filas "mismo equipo en otro laboratorio" se enlazan a su principal
        // (los equipos se crean en el orden recibido, así que por posición).
        for (let i = 0; i < equipos.length; i++) {
          const indice = equipos[i].equipo_principal_indice;
          if (indice == null) continue;
          await tx.equipoRecepcion.update({
            where: { id: creada.equipos[i].id },
            data: { equipo_principal_id: creada.equipos[indice].id },
          });
        }

        return tx.ordenTrabajo.findUnique({
          where: { id: creada.id },
          include: construirOrdenInclude(),
        });
      });
      this.notificacionesService.notificarRecepcionActualizada();
      return orden;
    } catch (error: any) {
      if (error?.code === 'P2002' && intento < 5) continue;
      if (error?.code === 'P2002') {
        throw new ConflictException(
          'No se pudo asignar un número de orden libre. Intente guardar de nuevo.',
        );
      }
      throw new BadRequestException(
        'Error al crear la orden de trabajo: ' +
          (error.message || 'Error de base de datos'),
      );
    }
    }
  }

  /**
   * Si el usuario vincula una proforma, se guarda la FK y se sincroniza el
   * texto visible n_proforma con su número; además la proforma pasa a
   * ACEPTADA (quedó EMITIDA al crearse). null → desvincula (limpia ambos);
   * undefined → no toca nada.
   */
  /**
   * RF-01 / RF-12: la proforma de una OT debe ser del mismo cliente, no estar
   * cancelada ni vencida, y estar firmada por Servicio al Cliente y por el
   * Jefe de SEC (así no se ejecuta nada que no esté aprobado).
   */
  private async validarProformaParaOrden(proformaId: number, clienteId: number) {
    const proforma = await this.prisma.proforma.findUnique({
      where: { id: proformaId },
      select: { numero: true, cliente_id: true, estado: true, firmas: { select: { rol: true } } },
    });
    if (!proforma) {
      throw new BadRequestException('La proforma seleccionada no existe.');
    }
    if (proforma.cliente_id !== clienteId) {
      throw new BadRequestException(
        `La proforma ${proforma.numero} es de otro cliente. Seleccione una proforma del cliente de la orden.`,
      );
    }
    if (proforma.estado === 'CANCELADA' || proforma.estado === 'VENCIDA') {
      throw new BadRequestException(
        `La proforma ${proforma.numero} está ${proforma.estado === 'CANCELADA' ? 'cancelada' : 'vencida'}; no se puede usar para una orden.`,
      );
    }
    const roles = new Set(proforma.firmas.map((f) => f.rol));
    if (!roles.has('SERVICIO_CLIENTE') || !roles.has('JEFE_SEC')) {
      throw new BadRequestException(
        `La proforma ${proforma.numero} aún no está firmada por Servicio al Cliente y el Jefe de SEC. Fírmela antes de crear la orden.`,
      );
    }
  }

  private async resolverProformaSync(
    proformaId: number | null | undefined,
  ): Promise<
    | { proforma_id: number; n_proforma: string }
    | { proforma_id: null; n_proforma: null }
    | undefined
  > {
    if (proformaId === undefined) return undefined;
    if (proformaId === null) return { proforma_id: null, n_proforma: null };
    const proforma = await this.prisma.proforma.findUnique({
      where: { id: proformaId },
      select: { id: true, numero: true },
    });
    if (!proforma) {
      throw new BadRequestException('La proforma seleccionada no existe');
    }
    // La proforma vinculada a una orden se considera ACEPTADA por el cliente.
    await this.prisma.proforma.update({
      where: { id: proforma.id },
      data: { estado: 'ACEPTADA' },
    });
    return { proforma_id: proforma.id, n_proforma: proforma.numero };
  }

  /** Equipos de una proforma que aún no se han recibido (RF-01). */
  equiposPendientesDeProforma(proformaId: number) {
    return equiposPendientes(this.prisma, proformaId);
  }

  /** Las fotos que se van a guardar deben existir y no ser de otro equipo. */
  private async validarFotosNuevas(ids: number[]) {
    if (ids.length === 0) return;
    const libres = await this.prisma.fotoEquipo.count({
      where: { id: { in: ids }, equipo_id: null },
    });
    if (libres !== ids.length) {
      throw new BadRequestException(
        'Alguna foto ya no está disponible o está repetida. Vuelva a subirla.',
      );
    }
  }

  private async asignarFotos(tx: Prisma.TransactionClient, equipoId: number, ids?: number[]) {
    if (!ids?.length) return;
    await tx.fotoEquipo.updateMany({
      where: { id: { in: ids }, equipo_id: null },
      data: { equipo_id: equipoId },
    });
  }

  /**
   * Al editar, `foto_ids` es la lista completa de fotos de ese equipo. Devuelve
   * las que se quitaron. A un equipo antiguo sin fotos no se le exigen; a uno
   * nuevo sí, y ninguno puede quedar por debajo del mínimo al quitar fotos.
   */
  private async validarFotosAlEditar(
    ordenId: number,
    equipos: {
      id?: number;
      equipo_principal_id?: number;
      equipo_descripcion?: string;
      foto_ids?: number[];
    }[],
  ) {
    const actuales = await this.prisma.fotoEquipo.findMany({
      where: { equipo: { orden_trabajo_id: ordenId } },
      select: { id: true, equipo_id: true, archivo: true },
    });
    const quitadas: { id: number; archivo: string }[] = [];
    const nuevas: number[] = [];

    for (const equipo of equipos) {
      const nombre = equipo.equipo_descripcion ?? '';
      if (!equipo.id) {
        if (!equipo.equipo_principal_id) exigirFotos(new Set(equipo.foto_ids).size, nombre);
        nuevas.push(...(equipo.foto_ids ?? []));
        continue;
      }
      if (!equipo.foto_ids) continue;
      const propias = actuales.filter((f) => f.equipo_id === equipo.id);
      const pedidas = new Set(equipo.foto_ids);
      const fuera = propias.filter((f) => !pedidas.has(f.id));
      if (fuera.length > 0 && pedidas.size < propias.length) exigirFotos(pedidas.size, nombre);
      quitadas.push(...fuera);
      nuevas.push(...equipo.foto_ids.filter((f) => !propias.some((p) => p.id === f)));
    }

    await this.validarFotosNuevas(nuevas);
    return quitadas;
  }

  /**
   * Un mismo equipo puede calibrarse en varios laboratorios (una fila por
   * laboratorio, enlazadas). Aquí se valida, al crear la orden, que cada enlace
   * apunte a una fila anterior que no sea a su vez un enlace y que un mismo
   * equipo no repita laboratorio.
   */
  private validarEnlacesDeEquipos(
    equipos: { equipo_principal_indice?: number; laboratorio_id?: number }[],
  ) {
    const labsPorPrincipal = new Map<number, Set<number>>();
    equipos.forEach((equipo, i) => {
      if (equipo.equipo_principal_indice == null) {
        labsPorPrincipal.set(i, new Set([equipo.laboratorio_id as number]));
      }
    });
    equipos.forEach((equipo, i) => {
      const indice = equipo.equipo_principal_indice;
      if (indice == null) return;
      if (indice >= i || equipos[indice]?.equipo_principal_indice != null) {
        throw new BadRequestException(
          'Un equipo en otro laboratorio debe enlazarse a un equipo principal anterior de la misma orden.',
        );
      }
      const usados = labsPorPrincipal.get(indice)!;
      if (usados.has(equipo.laboratorio_id as number)) {
        throw new BadRequestException(
          'Un mismo equipo no puede repetir el laboratorio: elija otro laboratorio para esa fila.',
        );
      }
      usados.add(equipo.laboratorio_id as number);
    });
  }

  /**
   * Al editar una orden, un equipo NUEVO puede enlazarse como "el mismo equipo
   * en otro laboratorio" de uno existente. El principal debe ser de esta misma
   * orden y no ser él mismo un enlace, y el laboratorio no puede repetirse
   * dentro del grupo.
   */
  private async validarEnlacesAlEditar(
    ordenId: number,
    equipos: { id?: number; equipo_principal_id?: number; laboratorio_id?: number }[],
  ) {
    const nuevosEnlazados = equipos.filter((e) => !e.id && e.equipo_principal_id);
    if (nuevosEnlazados.length === 0) return;

    const grupo = await this.prisma.equipoRecepcion.findMany({
      where: { orden_trabajo_id: ordenId },
      select: { id: true, laboratorio_id: true, equipo_principal_id: true },
    });
    const porId = new Map(grupo.map((e) => [e.id, e]));

    // Laboratorios ya usados por el equipo principal y sus filas adicionales.
    const usadosPorPrincipal = new Map<number, Set<number>>();
    for (const nuevo of nuevosEnlazados) {
      const principal = porId.get(nuevo.equipo_principal_id as number);
      if (!principal || principal.equipo_principal_id != null) {
        throw new BadRequestException(
          'El equipo principal no pertenece a esta orden o ya es una fila de otro laboratorio.',
        );
      }
      if (!usadosPorPrincipal.has(principal.id)) {
        const usados = new Set<number>([principal.laboratorio_id]);
        grupo
          .filter((e) => e.equipo_principal_id === principal.id)
          .forEach((e) => usados.add(e.laboratorio_id));
        usadosPorPrincipal.set(principal.id, usados);
      }
      const usados = usadosPorPrincipal.get(principal.id)!;
      if (usados.has(nuevo.laboratorio_id as number)) {
        throw new BadRequestException(
          'Ese equipo ya se calibra en ese laboratorio: elija otro laboratorio.',
        );
      }
      usados.add(nuevo.laboratorio_id as number);
    }
  }

  // Evita que un equipo quede etiquetado con una sub-área que en realidad
  // pertenece a otro laboratorio distinto al que se le asignó — mismo
  // criterio que ya se usa para validar servicio_id en certificados.service.ts.
  // Solo valida las filas que traen sub-área Y laboratorio definido (en la
  // edición, la sub-área se decide por el laboratorio seleccionado).
  private async validarSubAreasDeEquipos(
    equipos: { laboratorio_id?: number; sub_area_id?: number }[],
  ) {
    const conSubArea = equipos.filter(
      (e) => e.sub_area_id != null && e.laboratorio_id != null,
    );
    if (conSubArea.length === 0) return;

    const subAreas = await this.prisma.subAreaLaboratorio.findMany({
      where: { id: { in: conSubArea.map((e) => e.sub_area_id!) } },
      select: { id: true, laboratorio_id: true },
    });
    const porId = new Map(subAreas.map((s) => [s.id, s]));

    for (const equipo of conSubArea) {
      const subArea = porId.get(equipo.sub_area_id!);
      if (!subArea || subArea.laboratorio_id !== equipo.laboratorio_id) {
        throw new BadRequestException(
          'La sub-área seleccionada no pertenece al laboratorio elegido para ese equipo.',
        );
      }
    }
  }

  async findAll(
    user?: {
      id: number;
      isGod?: boolean;
      persona_id?: number;
      puesto?: string;
      laboratorio_id?: number;
    },
    vista: VistaRecepcion = 'todas',
  ) {
    // Con vista 'todas' (por defecto) vistaWhere es undefined y las consultas
    // quedan EXACTAMENTE como antes de existir las vistas.
    const vistaWhere = resolveVistaWhere(vista);

    if (user?.isGod) {
      return this.prisma.ordenTrabajo.findMany({
        where: vistaWhere ? { equipos: { some: vistaWhere } } : undefined,
        orderBy: { fecha_ingreso: 'desc' },
        include: construirOrdenInclude(vistaWhere),
      });
    }

    const personaId = user?.persona_id ?? null;
    const puesto = user?.puesto ?? '';
    const labId: number | null = user?.laboratorio_id ?? null;

    const where = resolveOrdenWhere(puesto, personaId, labId, user?.isGod);
    const equipoWhere = resolveEquipoWhere(puesto, personaId, labId, user?.isGod);
    const equipoWhereVista = conVista(equipoWhere, vistaWhere);

    return this.prisma.ordenTrabajo.findMany({
      // Solo órdenes con al menos un equipo de esta vista que la persona pueda
      // ver (no devolver órdenes vacías).
      where: vistaWhere
        ? { AND: [where ?? {}, { equipos: { some: equipoWhereVista } }] }
        : where,
      orderBy: { fecha_ingreso: 'desc' },
      include: construirOrdenInclude(equipoWhereVista),
    });
  }

  /**
   * Conteo de equipos por estado, con el MISMO alcance por rol que la lista.
   * Alimenta los indicadores de la bandeja sin descargar los equipos
   * archivados, que crecen con el tiempo.
   */
  async resumen(user?: {
    id: number;
    isGod?: boolean;
    persona_id?: number;
    puesto?: string;
    laboratorio_id?: number;
  }) {
    const equipoWhere = resolveEquipoWhere(
      user?.puesto ?? '',
      user?.persona_id ?? null,
      user?.laboratorio_id ?? null,
      user?.isGod,
    );

    const grupos = await this.prisma.equipoRecepcion.groupBy({
      by: ['estado'],
      where: equipoWhere,
      _count: { _all: true },
    });

    const porEstado = Object.fromEntries(
      Object.values(EstadoRecepcion).map((estado) => [estado, 0]),
    ) as Record<EstadoRecepcion, number>;
    let total = 0;
    for (const grupo of grupos) {
      porEstado[grupo.estado] = grupo._count._all;
      total += grupo._count._all;
    }
    return { total, por_estado: porEstado };
  }

  async findOne(
    id: number,
    user?: {
      id: number;
      isGod?: boolean;
      persona_id?: number;
      puesto?: string;
      laboratorio_id?: number;
    },
  ) {
    if (user?.isGod) {
      const orden = await this.prisma.ordenTrabajo.findUnique({
        where: { id },
        include: construirOrdenInclude(),
      });
      if (!orden) {
        throw new NotFoundException(
          `Orden de trabajo con ID ${id} no encontrada`,
        );
      }
      return orden;
    }

    const personaId = user?.persona_id ?? null;
    const puesto = user?.puesto ?? '';
    const labId: number | null = user?.laboratorio_id ?? null;

    const scopeWhere =
      resolveOrdenWhere(puesto, personaId, labId, user?.isGod) ?? {};
    const equipoWhere = resolveEquipoWhere(puesto, personaId, labId, user?.isGod);

    const orden = await this.prisma.ordenTrabajo.findFirst({
      where: { id, ...scopeWhere },
      include: construirOrdenInclude(equipoWhere),
    });

    if (!orden) {
      throw new NotFoundException(
        `Orden de trabajo con ID ${id} no encontrada`,
      );
    }
    return orden;
  }

  async update(id: number, dto: UpdateOrdenTrabajoDto) {
    const actual = await this.findOne(id);

    // RF-28: el número que asigna el sistema (OT-AAAA-NNNN) no se cambia, y a
    // mano no se puede escribir uno con ese formato (chocaría con la numeración).
    const numeroNuevo = dto.orden_trabajo_fisica?.trim();
    if (numeroNuevo && numeroNuevo !== actual.orden_trabajo_fisica) {
      if (/^OT-\d{4}-\d+$/.test(actual.orden_trabajo_fisica)) {
        throw new BadRequestException(
          'El número de una orden asignado por el sistema no se puede cambiar.',
        );
      }
      if (/^OT-/i.test(numeroNuevo)) {
        throw new BadRequestException(
          'Los números que empiezan con "OT-" los asigna el sistema; no se pueden escribir a mano.',
        );
      }
    }

    // RF-01: a una orden que ya tiene proforma no se le puede quitar. Las
    // órdenes antiguas sin proforma se siguen pudiendo editar.
    if (dto.proforma_id === null && actual.proforma_id != null) {
      throw new BadRequestException(
        'No se puede quitar la proforma de la orden de trabajo; puede cambiarla por otra proforma firmada del cliente.',
      );
    }
    if (typeof dto.proforma_id === 'number' && dto.proforma_id !== actual.proforma_id) {
      await this.validarProformaParaOrden(dto.proforma_id, dto.cliente_id ?? actual.cliente_id);
    }

    // RF-01: los equipos que se agregan también deben estar en la proforma.
    const proformaFinal = dto.proforma_id ?? actual.proforma_id;
    if (proformaFinal != null) {
      await validarEquiposDeLaProforma(
        this.prisma,
        proformaFinal,
        (dto.equipos ?? []).filter((e) => !e.id && !e.equipo_principal_id) as {
          equipo_descripcion: string;
          proforma_item?: number;
        }[],
        dto.equipos_eliminar,
      );
    }

    const { equipos, equipos_eliminar, proforma_id, ...header } = dto;
    const proformaSync = await this.resolverProformaSync(proforma_id);

    if (equipos && equipos.length > 0) {
      await this.validarSubAreasDeEquipos(equipos);
      await this.validarEnlacesAlEditar(id, equipos);
    }

    // Equipos que el usuario quitó expresamente en el formulario. Se eliminan
    // solo los ids indicados en `equipos_eliminar` y NO los que simplemente
    // faltan en `equipos`: la lista que recibe el formulario está filtrada por
    // rol y laboratorio (findAll), así que un equipo ausente puede ser uno que
    // el usuario ni siquiera ve.
    let equiposAEliminar: { id: number; equipo_descripcion: string }[] = [];
    if (equipos_eliminar && equipos_eliminar.length > 0) {
      equiposAEliminar = await this.prisma.equipoRecepcion.findMany({
        where: { orden_trabajo_id: id, id: { in: equipos_eliminar } },
        select: { id: true, equipo_descripcion: true },
      });
      if (equiposAEliminar.length !== new Set(equipos_eliminar).size) {
        throw new BadRequestException(
          'Alguno de los equipos a eliminar no pertenece a esta orden.',
        );
      }

      // La orden debe conservar al menos un equipo.
      const totalActual = await this.prisma.equipoRecepcion.count({
        where: { orden_trabajo_id: id },
      });
      const nuevos = (equipos ?? []).filter((e) => !e.id).length;
      if (totalActual - equiposAEliminar.length + nuevos < 1) {
        throw new BadRequestException(
          'La orden debe conservar al menos un equipo.',
        );
      }

      // Un equipo con certificados o facturado ya tiene trazabilidad que no
      // debe perderse: se rechaza antes de tocar nada.
      if (equiposAEliminar.length > 0) {
        const idsBorrar = equiposAEliminar.map((e) => e.id);
        const [conCertificado, facturados] = await Promise.all([
          this.prisma.certificado.findMany({
            where: { equipo_recepcion_id: { in: idsBorrar } },
            select: { equipo_recepcion_id: true },
          }),
          this.prisma.facturaDetalle.findMany({
            where: { equipo_recepcion_id: { in: idsBorrar } },
            select: { equipo_recepcion_id: true },
          }),
        ]);
        const bloqueados = new Set<number>([
          ...conCertificado.map((c) => c.equipo_recepcion_id),
          ...facturados
            .map((f) => f.equipo_recepcion_id)
            .filter((v): v is number => v !== null),
        ]);
        if (bloqueados.size > 0) {
          const nombres = equiposAEliminar
            .filter((e) => bloqueados.has(e.id))
            .map((e) => e.equipo_descripcion)
            .join(', ');
          throw new BadRequestException(
            `No se puede eliminar: ${nombres} ya tiene certificados o facturación asociados.`,
          );
        }
      }
    }

    const fotosQuitadas = await this.validarFotosAlEditar(id, equipos ?? []);
    // Las de los equipos eliminados se borran solas en la base; aquí, el archivo.
    const fotosDeEliminados = await this.prisma.fotoEquipo.findMany({
      where: { equipo_id: { in: equiposAEliminar.map((e) => e.id) } },
      select: { archivo: true },
    });

    try {
      const orden = await this.prisma.$transaction(async (tx) => {
        // 1) Cabecera de la orden
        await tx.ordenTrabajo.update({
          where: { id },
          data: {
            ...header,
            ...proformaSync,
            fecha_ingreso: toDate(header.fecha_ingreso),
          },
        });

        // Con otra proforma, las posiciones guardadas ya no significan lo mismo.
        if (typeof proforma_id === 'number' && proforma_id !== actual.proforma_id) {
          await tx.equipoRecepcion.updateMany({
            where: { orden_trabajo_id: id },
            data: { proforma_item: null },
          });
        }

        // 2) Detalle: los equipos con `id` se actualizan y los que no traen
        // `id` se crean (equipos nuevos dentro de una orden ya registrada).
        // La fase (`estado`) queda fuera del DTO — se mueve con el flujo de
        // estados o con el ajuste manual del administrador.
        if (equipos && equipos.length > 0) {
          for (const equipo of equipos) {
            const dataEquipo: any = {
              equipo_descripcion: equipo.equipo_descripcion,
              marca: equipo.marca || null,
              modelo: equipo.modelo || null,
              codigo_serie: equipo.codigo_serie || null,
              codigo_cmee: equipo.codigo_cmee || null,
              accesorios: equipo.accesorios || null,
              requerimientos_calibracion:
                equipo.requerimientos_calibracion || null,
              // Solo se toca si el formulario lo envía (undefined = dejarlo igual).
              ...(equipo.tipo_requerimiento !== undefined
                ? { tipo_requerimiento: equipo.tipo_requerimiento || null }
                : {}),
              laboratorio_id: equipo.laboratorio_id,
              fecha_ingreso_laboratorio: toDate(
                equipo.fecha_ingreso_laboratorio,
              ),
            };
            // La sub-área es opcional: solo se toca si el cliente la envía
            // explícitamente (undefined = dejarla como está; null = quitarla).
            if (equipo.sub_area_id !== undefined) {
              dataEquipo.sub_area_id = equipo.sub_area_id;
            }

            if (equipo.id) {
              await tx.equipoRecepcion.update({
                where: { id: equipo.id },
                data: dataEquipo,
              });
              await this.asignarFotos(tx, equipo.id, equipo.foto_ids);
            } else {
              const nuevo = await tx.equipoRecepcion.create({
                data: {
                  ...dataEquipo,
                  orden_trabajo_id: id,
                  proforma_item: equipo.proforma_item ?? null,
                  // "Mismo equipo en otro laboratorio" (ver validarEnlacesAlEditar).
                  ...(equipo.equipo_principal_id
                    ? { equipo_principal_id: equipo.equipo_principal_id }
                    : {}),
                },
              });
              await this.asignarFotos(tx, nuevo.id, equipo.foto_ids);
            }
          }
        }

        if (fotosQuitadas.length > 0) {
          await tx.fotoEquipo.deleteMany({
            where: { id: { in: fotosQuitadas.map((f) => f.id) } },
          });
        }

        // 3) Equipos quitados en el formulario (el historial de fases del
        // equipo se elimina con él; los certificados ya se descartaron arriba).
        if (equiposAEliminar.length > 0) {
          const idsBorrar = equiposAEliminar.map((e) => e.id);
          await tx.historialEstado.deleteMany({
            where: { equipo_recepcion_id: { in: idsBorrar } },
          });
          await tx.equipoRecepcion.deleteMany({
            where: { id: { in: idsBorrar } },
          });
        }

        const despues = await tx.ordenTrabajo.findUnique({
          where: { id },
          include: construirOrdenInclude(),
        });
        // Si cambió algo que sale impreso, las firmas ya no respaldan la orden.
        if (huellaImpresa(actual) !== huellaImpresa(despues)) {
          await tx.ordenTrabajoFirma.deleteMany({ where: { orden_id: id } });
          await tx.enlaceFirmaOrden.deleteMany({ where: { orden_id: id } });
        }
        return despues;
      });
      await borrarArchivosFoto([...fotosQuitadas, ...fotosDeEliminados]);
      this.notificacionesService.notificarRecepcionActualizada();
      return orden;
    } catch (error: any) {
      // P2002 = violación de unicidad (ej. el nº de orden física ya existe)
      if (error?.code === 'P2002') {
        throw new BadRequestException(
          'El número de orden física ya está registrado en otra orden.',
        );
      }
      throw new BadRequestException(
        'Error al actualizar la orden de trabajo: ' +
          (error.message || 'Error de base de datos'),
      );
    }
  }

  /**
   * Fase A del flujograma: registro de fecha de calibración y próxima
   * calibración de un equipo (base de las alertas de la Fase D). String vacío
   * limpia la fecha; undefined la deja como está.
   */
  async registrarFechasCalibracion(
    id: number,
    dto: RegistrarFechasCalibracionDto,
  ) {
    const equipo = await this.prisma.equipoRecepcion.findUnique({
      where: { id },
    });
    if (!equipo) {
      throw new NotFoundException(`Equipo con ID ${id} no encontrado`);
    }

    try {
      const actualizado = await this.prisma.equipoRecepcion.update({
        where: { id },
        data: {
          fecha_calibracion:
            dto.fecha_calibracion === ''
              ? null
              : toDate(dto.fecha_calibracion),
          fecha_proxima_calibracion:
            dto.fecha_proxima_calibracion === ''
              ? null
              : toDate(dto.fecha_proxima_calibracion),
        },
        include: EQUIPO_INCLUDE,
      });
      this.notificacionesService.notificarRecepcionActualizada();
      return actualizado;
    } catch (error: any) {
      throw new BadRequestException(
        'Error al registrar las fechas de calibración: ' +
          (error.message || 'Error de base de datos'),
      );
    }
  }

  async remove(id: number) {
    await this.findOne(id);

    try {
      const eliminada = await this.prisma.$transaction(async (tx) => {
        const equipos = await tx.equipoRecepcion.findMany({
          where: { orden_trabajo_id: id },
          select: { id: true },
        });
        const equipoIds = equipos.map((e) => e.id);
        const fotos = await tx.fotoEquipo.findMany({
          where: { equipo_id: { in: equipoIds } },
          select: { archivo: true },
        });

        if (equipoIds.length > 0) {
          await tx.firmaDigital.deleteMany({
            where: { certificado: { equipo_recepcion_id: { in: equipoIds } } },
          });
          await tx.certificado.deleteMany({
            where: { equipo_recepcion_id: { in: equipoIds } },
          });
          await tx.historialEstado.deleteMany({
            where: { equipo_recepcion_id: { in: equipoIds } },
          });
          await tx.equipoRecepcion.deleteMany({
            where: { id: { in: equipoIds } },
          });
        }

        return { orden: await tx.ordenTrabajo.delete({ where: { id } }), fotos };
      });
      await borrarArchivosFoto(eliminada.fotos);
      this.notificacionesService.notificarRecepcionActualizada();
      return eliminada.orden;
    } catch (error: any) {
      throw new BadRequestException(
        'Error al eliminar la orden de trabajo: ' +
          (error.message || 'Error de base de datos'),
      );
    }
  }

  // ------------------------------------------------------------------
  // Operaciones a nivel de Equipo (Detalle)
  // ------------------------------------------------------------------

  private async findOneEquipo(id: number) {
    const equipo = await this.prisma.equipoRecepcion.findUnique({
      where: { id },
      include: EQUIPO_INCLUDE,
    });
    if (!equipo) {
      throw new NotFoundException(`Equipo con ID ${id} no encontrado`);
    }
    return equipo;
  }

  /**
   * Diagnóstico: quién sería notificado para un equipo si llegara (o
   * volviera a llegar) a `estado`, sin crear ninguna notificación de
   * verdad. Existe porque "a X no le llega la notificación" no se puede
   * depurar solo leyendo el código — hay que poder ver en vivo qué
   * devuelve la resolución de destinatarios contra los datos reales
   * (puesto, departamento, vínculo departamento↔laboratorio).
   */
  async previsualizarNotificacion(equipoId: number, estado: EstadoRecepcion) {
    const equipo = await this.findOneEquipo(equipoId);
    return resolverDestinatarios(this.prisma, equipo, estado);
  }

  // También se usa para REASIGNAR: si el OBT eligió mal al técnico, puede
  // volver a llamar este mismo método con otro tecnico_id — el nuevo
  // técnico queda notificado igual que en la asignación inicial.
  async asignarTecnico(
    equipoId: number,
    dto: AsignarTecnicoDto,
    user?: {
      isGod?: boolean;
      puesto?: string;
      laboratorio_id?: number;
    },
  ) {
    const equipo = await this.findOneEquipo(equipoId);

    if (user && !user.isGod) {
      const n = normalizePuesto(user.puesto ?? '');
      const esObservador = n.includes('observador');
      if (esObservador && equipo.laboratorio_id !== user.laboratorio_id) {
        throw new ForbiddenException(
          'No tienes permiso para asignar técnicos a equipos de otro laboratorio',
        );
      }
    }

    const equipoActualizado = await this.prisma.equipoRecepcion.update({
      where: { id: equipoId },
      data: {
        tecnico_id: dto.tecnico_id,
        estado: EstadoRecepcion.EN_CALIBRACION,
      },
      include: EQUIPO_INCLUDE,
    });

    await notificarResponsablesEquipo(
      this.prisma,
      this.notificacionesService,
      equipoActualizado,
      EstadoRecepcion.EN_CALIBRACION,
    );
    this.notificacionesService.notificarRecepcionActualizada();

    return equipoActualizado;
  }

  async updateEquipoStatus(
    equipoId: number,
    estado: EstadoRecepcion,
  ) {
    await this.findOneEquipo(equipoId);
    return this.prisma.equipoRecepcion.update({
      where: { id: equipoId },
      data: { estado },
      include: EQUIPO_INCLUDE,
    });
  }

  /**
   * Cambio MANUAL de fase reservado a administradores (nivel 5): corrige
   * errores del flujo cuando un usuario avanzó o rechazó por equivocación.
   *
   * A diferencia de transicionEstado(), NO aplica la máquina de estados — el
   * admin elige el estado destino libremente (hacia adelante o hacia atrás).
   * De todos modos queda trazado en historial_estado con accion='AJUSTE_ADMIN'
   * y se notifica a quien deba actuar en la nueva fase, para que el flujo
   * retome con la notificación correcta. No borra certificados ni firmas:
   * la corrección es solo de fase; si hace falta limpiar documentos, el
   * admin puede rechazar por el flujo normal o eliminar la orden.
   */
  async cambiarFaseAdmin(
    equipoId: number,
    dto: CambiarFaseAdminDto,
    user: any,
  ) {
    const equipo = await this.findOneEquipo(equipoId);
    const estadoAnterior = equipo.estado;
    const estadoNuevo = dto.estado;

    if (estadoNuevo === estadoAnterior) {
      throw new BadRequestException(
        `El equipo ya se encuentra en el estado ${estadoNuevo.replace(/_/g, ' ')}`,
      );
    }

    const personaId = user?.persona_id ?? null;

    const equipoActualizado = await this.prisma.$transaction(async (tx) => {
      await tx.equipoRecepcion.update({
        where: { id: equipoId },
        data: { estado: estadoNuevo },
      });

      await tx.historialEstado.create({
        data: {
          equipo_recepcion_id: equipoId,
          estado_anterior: estadoAnterior,
          estado_nuevo: estadoNuevo,
          accion: 'AJUSTE_ADMIN',
          observaciones: dto.observaciones ?? null,
          realizado_por_id: personaId ?? 1,
        },
      });

      return tx.equipoRecepcion.findUnique({
        where: { id: equipoId },
        include: EQUIPO_INCLUDE,
      });
    });

    // Mismo criterio que transicionEstado: notificar después del commit y sin
    // dejar que un fallo de notificación revierta o bloquee el cambio (el
    // helper además nunca lanza).
    if (equipoActualizado) {
      await notificarResponsablesEquipo(
        this.prisma,
        this.notificacionesService,
        equipoActualizado,
        estadoNuevo,
        {
          motivo: dto.observaciones ?? undefined,
        },
      );
    }
    this.notificacionesService.notificarRecepcionActualizada();

    return equipoActualizado;
  }

  async transicionEstado(
    equipoId: number,
    dto: TransicionEstadoDto,
    user: any,
  ) {
    const equipo = await this.prisma.equipoRecepcion.findUnique({
      where: { id: equipoId },
    });

    if (!equipo) {
      throw new NotFoundException(`Equipo con ID ${equipoId} no encontrado`);
    }

    const personaId = user.persona_id;
    const puesto = user.puesto ?? '';

    const n = normalizePuesto(puesto);
    const estadoActual = equipo.estado;
    const accion = dto.accion;
    const observaciones = dto.observaciones;

    if (accion === 'RECHAZAR' && !observaciones?.trim()) {
      throw new BadRequestException(
        'Las observaciones son obligatorias cuando se rechaza',
      );
    }

    let estadoNuevo: EstadoRecepcion | null = null;

    const esObservador = n.includes('observador');
    const esTecnico = n.includes('tecnico') && !n.includes('observador');
    // "Jefe Departamento Gestión de la Calidad" no participa de este flujo,
    // pero su puesto también contiene la palabra "jefe" — se excluye para
    // que no cuele como Jefe de Laboratorio en REVISION_JEFE.
    const esJefe = n.includes('jefe') && !n.includes('calidad');
    const esDirector = n.includes('director');
    const esRSEC = n.includes('responsable servicio al cliente');

    switch (estadoActual) {
      case EstadoRecepcion.EN_CALIBRACION:
        if (!esTecnico) {
          throw new ForbiddenException(
            'Solo el técnico asignado puede enviar a revisión',
          );
        }
        if (equipo.tecnico_id !== personaId) {
          throw new ForbiddenException(
            'No eres el técnico asignado a este equipo',
          );
        }
        if (accion === 'APROBAR') {
          estadoNuevo = EstadoRecepcion.REVISION_OBT;
        } else {
          throw new BadRequestException(
            'No puedes rechazar desde calibración activa',
          );
        }
        break;

      case EstadoRecepcion.REVISION_OBT:
        if (!esObservador && !esJefe) {
          throw new ForbiddenException(
            'Solo el Observador Técnico o Jefe puede revisar',
          );
        }
        if (esObservador && equipo.laboratorio_id !== user.laboratorio_id) {
          throw new ForbiddenException(
            'No tienes permiso para revisar equipos de otro laboratorio',
          );
        }
        if (accion === 'APROBAR') {
          estadoNuevo = EstadoRecepcion.PENDIENTE_FIRMA_TECNICO;
        } else {
          estadoNuevo = EstadoRecepcion.EN_CALIBRACION;
        }
        break;

      // PENDIENTE_FIRMA_TECNICO, REVISION_JEFE y REVISION_DIRECTOR avanzan
      // ÚNICAMENTE firmando de verdad (ver certificados.service.ts#firmar,
      // que exige un PDF con firma PAdES verificada criptográficamente antes
      // de tocar el estado). Este endpoint genérico solo puede rechazar en
      // estos tres pasos — de lo contrario un certificado podía terminar
      // "aprobado" sin que nadie lo hubiera firmado realmente.
      case EstadoRecepcion.PENDIENTE_FIRMA_TECNICO:
        if (!esTecnico) {
          throw new ForbiddenException(
            'Solo el técnico asignado puede firmar',
          );
        }
        if (equipo.tecnico_id !== personaId) {
          throw new ForbiddenException(
            'No eres el técnico asignado a este equipo',
          );
        }
        if (accion === 'APROBAR') {
          throw new BadRequestException(
            'Este paso requiere firmar digitalmente el reporte, no se puede aprobar sin firma',
          );
        }
        estadoNuevo = EstadoRecepcion.EN_CALIBRACION;
        break;

      case EstadoRecepcion.REVISION_JEFE:
        if (!esJefe) {
          throw new ForbiddenException(
            'Solo el Jefe de Laboratorio puede revisar',
          );
        }
        if (accion === 'APROBAR') {
          throw new BadRequestException(
            'Este paso requiere firmar digitalmente el reporte, no se puede aprobar sin firma',
          );
        }
        estadoNuevo = EstadoRecepcion.REVISION_OBT;
        break;

      case EstadoRecepcion.REVISION_DIRECTOR:
        if (!esDirector) {
          throw new ForbiddenException(
            'Solo el Director puede revisar',
          );
        }
        if (accion === 'APROBAR') {
          throw new BadRequestException(
            'Este paso requiere firmar digitalmente el certificado, no se puede aprobar sin firma',
          );
        }
        estadoNuevo = EstadoRecepcion.REVISION_JEFE;
        break;

      case EstadoRecepcion.LISTO_PARA_ENTREGA: {
        // La entrega (paso a FINALIZADO) se realiza sobre la ORDEN COMPLETA,
        // no por equipo individual — ver entregarOrden() / endpoint
        // `orden/:id/entregar`. Aquí solo se conserva el rechazo por equipo
        // (vuelve a revisión del Director), que sí es una acción sobre un
        // solo equipo.
        const ordenEntrega = await this.prisma.ordenTrabajo.findUnique({
          where: { id: equipo.orden_trabajo_id },
          select: { recibe_responsable_id: true },
        });
        const esReceptor =
          ordenEntrega?.recibe_responsable_id != null &&
          ordenEntrega.recibe_responsable_id === personaId;
        if (!esRSEC && !esReceptor) {
          throw new ForbiddenException(
            'Solo el receptor de la orden puede gestionar la entrega',
          );
        }
        if (accion === 'APROBAR') {
          throw new BadRequestException(
            'La entrega se realiza sobre la orden completa. Use "Entregar orden" para finalizar todos sus equipos.',
          );
        }
        estadoNuevo = EstadoRecepcion.REVISION_DIRECTOR;
        break;
      }

      default:
        throw new BadRequestException(
          `No se puede transicionar desde el estado ${estadoActual}`,
        );
    }

    const rutasArchivosEliminados: string[] = [];

    const equipoActualizado = await this.prisma.$transaction(async (tx) => {
      await tx.equipoRecepcion.update({
        where: { id: equipoId },
        data: { estado: estadoNuevo! },
      });

      // Si el paso fue rechazado, se eliminan los certificados y reportes
      // subidos (registros y archivos físicos) para que el técnico vuelva a
      // subirlos desde cero. También se borran las firmas asociadas.
      if (accion === 'RECHAZAR') {
        const certificados = await tx.certificado.findMany({
          where: { equipo_recepcion_id: equipoId },
          select: {
            id: true,
            ruta_archivo_reporte: true,
            ruta_archivo_certificado: true,
          },
        });
        for (const certificado of certificados) {
          await tx.firmaDigital.deleteMany({
            where: { certificado_id: certificado.id },
          });
          await tx.certificado.delete({ where: { id: certificado.id } });
          rutasArchivosEliminados.push(
            certificado.ruta_archivo_reporte,
            certificado.ruta_archivo_certificado,
          );
        }
      }

      await tx.historialEstado.create({
        data: {
          equipo_recepcion_id: equipoId,
          estado_anterior: estadoActual,
          estado_nuevo: estadoNuevo!,
          accion,
          observaciones: observaciones ?? null,
          realizado_por_id: personaId ?? 1,
        },
      });

      return tx.equipoRecepcion.findUnique({
        where: { id: equipoId },
        include: EQUIPO_INCLUDE,
      });
    });

    // Los archivos físicos se borran tras el commit (mejor esfuerzo): un
    // fallo al eliminar el archivo jamás debe revertir el rechazo ya
    // confirmado en BD.
    for (const ruta of rutasArchivosEliminados) {
      fs.unlink(ruta, () => {
        /* mejor esfuerzo */
      });
    }

    // Se notifica después de que la transición ya quedó confirmada en BD —
    // un fallo al notificar nunca debe revertir ni bloquear el cambio de
    // estado (ver notificarResponsablesEquipo, que además nunca lanza).
    if (equipoActualizado) {
      await notificarResponsablesEquipo(
        this.prisma,
        this.notificacionesService,
        equipoActualizado,
        estadoNuevo!,
        {
          rechazado: accion === 'RECHAZAR',
          motivo: observaciones ?? undefined,
        },
      );
    }

    this.notificacionesService.notificarRecepcionActualizada();

    return equipoActualizado;
  }

  /**
   * Entrega (o rechaza) la orden COMPLETA de una sola vez. A diferencia de
   * transicionEstado(), que actúa sobre un único equipo, esta acción trabaja a
   * nivel de orden: la entrega es un hecho único de la orden (el comprobante y
   * el cobro ya son por orden), así que todos sus equipos deben quedar en
   * FINALIZADO juntos.
   *
   * Regla de negocio: solo se puede entregar cuando TODOS los equipos de la
   * orden llegaron a LISTO_PARA_ENTREGA (o ya están FINALIZADO). Si falta
   * aunque sea uno por llegar a esa fase, se rechaza — así no se entregan
   * órdenes a medio camino.
   */
  async entregarOrden(ordenId: number, dto: EntregarOrdenDto, user: any) {
    const personaId = user.persona_id;
    const n = normalizePuesto(user.puesto ?? '');
    const esRSEC = n.includes('responsable servicio al cliente');

    const orden = await this.prisma.ordenTrabajo.findUnique({
      where: { id: ordenId },
      select: {
        id: true,
        orden_trabajo_fisica: true,
        comprobante_ruta: true,
        monto_comprobante: true,
        recibe_responsable_id: true,
        cliente: { select: { tipo: true } },
        equipos: {
          select: {
            id: true,
            estado: true,
            equipo_descripcion: true,
            laboratorio_id: true,
            tecnico_id: true,
          },
        },
      },
    });
    if (!orden) {
      throw new NotFoundException(`Orden con ID ${ordenId} no encontrada`);
    }

    // La entrega la registra el RECEPTOR de la orden o, si existe, el
    // Responsable Servicio al Cliente (RSEC) — mismo criterio que el flujo
    // por equipo.
    const esReceptor =
      orden.recibe_responsable_id != null &&
      orden.recibe_responsable_id === personaId;
    if (!esRSEC && !esReceptor) {
      throw new ForbiddenException(
        'Solo el receptor de la orden puede gestionar la entrega',
      );
    }

    const equipos = orden.equipos ?? [];
    if (equipos.length === 0) {
      throw new BadRequestException('La orden no tiene equipos para entregar');
    }

    // Pendientes de entrega = los que aún están en LISTO_PARA_ENTREGA. Los
    // FINALIZADO ya se entregaron antes (se permiten para poder cerrar la
    // orden de una en una si algo quedó a medias).
    const pendientes = equipos.filter(
      (e) => e.estado === EstadoRecepcion.LISTO_PARA_ENTREGA,
    );

    if (dto.accion === 'APROBAR') {
      // Regla principal: nadie atrasado. Todos deben estar LISTO_PARA_ENTREGA
      // o ya FINALIZADO.
      const atrasados = equipos.filter(
        (e) =>
          e.estado !== EstadoRecepcion.LISTO_PARA_ENTREGA &&
          e.estado !== EstadoRecepcion.FINALIZADO,
      );
      if (atrasados.length > 0) {
        throw new BadRequestException(
          `No se puede entregar: ${atrasados.length} equipo(s) de la orden aún no están en "Listo para entrega".`,
        );
      }
      if (pendientes.length === 0) {
        throw new BadRequestException('La orden ya fue entregada por completo.');
      }
      // Condición de pago. Los clientes militares no pagan: siempre SIN_COSTO.
      // Los demás pagan al retirar (CONTADO: comprobante + monto pagado) o
      // después (CREDITO: solo el monto sin IVA; el comprobante se sube luego).
      const condicion: 'CONTADO' | 'CREDITO' | 'SIN_COSTO' =
        orden.cliente?.tipo === 'MILITAR'
          ? 'SIN_COSTO'
          : (dto.condicion_pago ?? 'CONTADO');
      if (
        condicion === 'CONTADO' &&
        (!orden.comprobante_ruta || orden.monto_comprobante == null)
      ) {
        throw new BadRequestException(
          'Antes de entregar debe subir el comprobante (foto o PDF) y el monto de la orden.',
        );
      }
      if (condicion === 'CREDITO' && !(Number(dto.monto_sin_iva) > 0)) {
        throw new BadRequestException(
          'Para entregar con pago pendiente ingrese el monto sin IVA de la orden.',
        );
      }
      // RF-10: sin comprobante, el certificado solo sale con un crédito que el
      // Director haya aprobado para esta orden.
      if (
        condicion === 'CREDITO' &&
        !(await this.prisma.solicitudCredito.findFirst({
          where: { orden_id: ordenId, estado: 'APROBADA' },
          select: { id: true },
        }))
      ) {
        throw new BadRequestException(
          'Para entregar con pago pendiente la orden necesita un crédito aprobado por el Director. ' +
            'Pida a Financiero que lo solicite en Gestión Financiera → Créditos.',
        );
      }
      // La nota de entrega (formato AC1.2.F2-1) es obligatoria: se llena en el
      // aplicativo y se imprime para la firma del cliente.
      const nota = await this.prisma.notaEntregaOrden.findUnique({
        where: { orden_trabajo_id: ordenId },
        select: { id: true },
      });
      if (!nota) {
        throw new BadRequestException(
          'Antes de entregar debe llenar la nota de entrega de la orden.',
        );
      }

      await this.prisma.$transaction(async (tx) => {
        await tx.ordenTrabajo.update({
          where: { id: ordenId },
          data: {
            condicion_pago: condicion,
            monto_sin_iva:
              condicion === 'CREDITO' ? Number(dto.monto_sin_iva) : null,
          },
        });
        for (const eq of pendientes) {
          await tx.equipoRecepcion.update({
            where: { id: eq.id },
            data: { estado: EstadoRecepcion.FINALIZADO },
          });
          await tx.historialEstado.create({
            data: {
              equipo_recepcion_id: eq.id,
              estado_anterior: eq.estado,
              estado_nuevo: EstadoRecepcion.FINALIZADO,
              accion: 'APROBAR',
              observaciones: dto.observaciones ?? null,
              realizado_por_id: personaId ?? 1,
            },
          });
        }
      });

      // Tras el commit: se avisa a Financiero (una sola vez por orden) y se
      // refresca la bandeja. Ninguna notificación revierte la entrega. Las
      // órdenes sin costo (clientes militares) no se facturan.
      if (condicion !== 'SIN_COSTO') {
        await this.notificarOrdenListaFacturar(ordenId);
      }
      this.notificacionesService.notificarRecepcionActualizada();

      return { entregados: pendientes.length, total: equipos.length };
    }

    if (dto.accion === 'RECHAZAR') {
      if (!dto.observaciones?.trim()) {
        throw new BadRequestException(
          'Las observaciones son obligatorias cuando se rechaza',
        );
      }
      if (pendientes.length === 0) {
        throw new BadRequestException(
          'No hay equipos pendientes de entrega para rechazar.',
        );
      }

      await this.prisma.$transaction(async (tx) => {
        for (const eq of pendientes) {
          await tx.equipoRecepcion.update({
            where: { id: eq.id },
            data: { estado: EstadoRecepcion.REVISION_DIRECTOR },
          });
          await tx.historialEstado.create({
            data: {
              equipo_recepcion_id: eq.id,
              estado_anterior: eq.estado,
              estado_nuevo: EstadoRecepcion.REVISION_DIRECTOR,
              accion: 'RECHAZAR',
              observaciones: dto.observaciones ?? null,
              realizado_por_id: personaId ?? 1,
            },
          });
        }
      });

      // Se notifica al Director que debe volver a revisar (por cada equipo).
      // A diferencia del rechazo por equipo, aquí NO se borran certificados:
      // el rechazo a nivel entrega cuestiona la entrega, no invalida el trabajo
      // de calibración ya firmado.
      for (const eq of pendientes) {
        await notificarResponsablesEquipo(
          this.prisma,
          this.notificacionesService,
          {
            id: eq.id,
            equipo_descripcion: eq.equipo_descripcion,
            laboratorio_id: eq.laboratorio_id,
            tecnico_id: eq.tecnico_id,
          },
          EstadoRecepcion.REVISION_DIRECTOR,
          { rechazado: true, motivo: dto.observaciones },
        );
      }
      this.notificacionesService.notificarRecepcionActualizada();

      return { rechazados: pendientes.length, total: equipos.length };
    }

    throw new BadRequestException('Acción no válida (debe ser APROBAR o RECHAZAR)');
  }

  // ---------------------------------------------------------------------
  // NOTA DE ENTREGA (formato AC1.2.F2-1)
  // ---------------------------------------------------------------------

  private aFechaIso(d: Date | null | undefined): string | null {
    return d ? d.toISOString().slice(0, 10) : null;
  }

  private deFechaIso(valor: string | undefined | null): Date | null {
    if (!valor) return null;
    // "YYYY-MM-DD" → medianoche UTC, para que la fecha no se corra por zona horaria.
    return new Date(`${valor.slice(0, 10)}T00:00:00.000Z`);
  }

  /** Quién puede llenar la nota: igual que la entrega (receptor o RSEC). */
  private puedeGestionarEntrega(
    user: any,
    recibeResponsableId: number | null,
  ): boolean {
    if (user?.isGod) return true;
    const n = normalizePuesto(user?.puesto ?? '');
    const esRSEC = n.includes('responsable servicio al cliente');
    const esReceptor =
      recibeResponsableId != null && recibeResponsableId === user?.persona_id;
    return esRSEC || esReceptor;
  }

  /**
   * Nota de entrega de la orden: la guardada (si existe) y una SUGERENCIA
   * prellenada con los datos de la orden (cliente y equipos), para que quien
   * entrega solo complete lo que falta.
   */
  async obtenerNotaEntrega(ordenId: number, user: any) {
    const orden = await this.prisma.ordenTrabajo.findUnique({
      where: { id: ordenId },
      select: {
        id: true,
        orden_trabajo_fisica: true,
        recibe_responsable_id: true,
        cliente: {
          select: { nombre: true, representante: true, direccion: true, telefono: true, ruc: true, email: true },
        },
        equipos: {
          orderBy: { id: 'asc' },
          select: {
            id: true,
            estado: true,
            equipo_descripcion: true,
            marca: true,
            modelo: true,
            codigo_serie: true,
            codigo_cmee: true,
            accesorios: true,
            fecha_calibracion: true,
            equipo_principal_id: true,
            certificados: { select: { id: true }, take: 1 },
          },
        },
        facturas: { select: { numero: true }, orderBy: { id: 'asc' } },
        nota_entrega: { include: { equipos: { orderBy: { orden: 'asc' } } } },
        solicitudes_credito: {
          where: { estado: 'APROBADA' },
          orderBy: { plazo_dias: 'desc' },
          take: 1,
          select: { plazo_dias: true },
        },
      },
    });
    if (!orden) {
      throw new NotFoundException(`Orden de trabajo ${ordenId} no encontrada`);
    }

    let entrega = { nombre: '', ci: '' };
    if (user?.persona_id) {
      const persona = await this.prisma.persona.findUnique({
        where: { id: user.persona_id },
        select: { nombre: true, apellidos: true, cedula_identidad: true },
      });
      if (persona) {
        entrega = {
          nombre: `${persona.nombre} ${persona.apellidos}`.trim(),
          ci: persona.cedula_identidad ?? '',
        };
      }
    }

    const sugerencia = {
      numero: '',
      fecha_egreso: new Date().toISOString().slice(0, 10),
      cliente: orden.cliente.nombre,
      representante: orden.cliente.representante,
      direccion: orden.cliente.direccion,
      telefono: orden.cliente.telefono,
      observaciones: '',
      envio_empresa: '',
      envio_destinatario: '',
      envio_ciudad: '',
      envio_guia: '',
      envio_fecha: '',
      envio_factura_cmee: orden.facturas.map((f) => f.numero).join(', ').slice(0, 50),
      cliente_firma_nombre: '',
      cliente_firma_ci: '',
      cmee_firma_nombre: entrega.nombre,
      cmee_firma_ci: entrega.ci,
      // Un equipo calibrado en varios laboratorios sale UNA sola vez: es calibrado
      // y con certificado solo si todas sus calibraciones lo están.
      equipos: orden.equipos
        .filter((e) => e.equipo_principal_id == null)
        .map((e) => {
          const filas = [
            e,
            ...orden.equipos.filter((x) => x.equipo_principal_id === e.id),
          ];
          return {
            equipo: e.equipo_descripcion,
            marca: e.marca ?? '',
            modelo: e.modelo ?? '',
            serie_codigo: e.codigo_serie ?? e.codigo_cmee ?? '',
            accesorios: e.accesorios ?? '',
            calibracion: filas.every((f) => f.fecha_calibracion) ? 'CALIBRADO' : '',
            certificado: filas.every((f) => f.certificados.length > 0) ? 'CON_CERTIFICADO' : '',
            informe: '',
          };
        }),
    };

    const n = orden.nota_entrega;
    const nota = n
      ? {
          id: n.id,
          numero: n.numero,
          fecha_egreso: this.aFechaIso(n.fecha_egreso),
          cliente: n.cliente,
          representante: n.representante,
          direccion: n.direccion,
          telefono: n.telefono,
          observaciones: n.observaciones ?? '',
          envio_empresa: n.envio_empresa ?? '',
          envio_destinatario: n.envio_destinatario ?? '',
          envio_ciudad: n.envio_ciudad ?? '',
          envio_guia: n.envio_guia ?? '',
          envio_fecha: this.aFechaIso(n.envio_fecha) ?? '',
          envio_factura_cmee: n.envio_factura_cmee ?? '',
          cliente_firma_nombre: n.cliente_firma_nombre ?? '',
          cliente_firma_ci: n.cliente_firma_ci ?? '',
          cmee_firma_nombre: n.cmee_firma_nombre ?? '',
          cmee_firma_ci: n.cmee_firma_ci ?? '',
          equipos: n.equipos.map((e) => ({
            equipo: e.equipo,
            marca: e.marca ?? '',
            modelo: e.modelo ?? '',
            serie_codigo: e.serie_codigo ?? '',
            accesorios: e.accesorios ?? '',
            calibracion: e.calibracion ?? '',
            certificado: e.certificado ?? '',
            informe: e.informe ?? '',
          })),
        }
      : null;

    const entregada =
      orden.equipos.length > 0 &&
      orden.equipos.every((e) => e.estado === EstadoRecepcion.FINALIZADO);

    return {
      orden_trabajo_fisica: orden.orden_trabajo_fisica,
      entregada,
      // Plazo del crédito aprobado, si lo hay: habilita "Pago pendiente".
      credito_aprobado: orden.solicitudes_credito[0]?.plazo_dias ?? null,
      // RF-14: solo para avisar antes de entregar; no impide la entrega.
      datos_faltantes: orden.cliente ? datosFaltantes(orden.cliente) : [],
      puede_editar:
        !entregada && this.puedeGestionarEntrega(user, orden.recibe_responsable_id),
      nota,
      sugerencia,
    };
  }

  /** Crea o reemplaza la nota de entrega de la orden (una por orden). */
  async guardarNotaEntrega(ordenId: number, dto: GuardarNotaEntregaDto, user: any) {
    const orden = await this.prisma.ordenTrabajo.findUnique({
      where: { id: ordenId },
      select: {
        id: true,
        recibe_responsable_id: true,
        equipos: { select: { estado: true } },
      },
    });
    if (!orden) {
      throw new NotFoundException(`Orden de trabajo ${ordenId} no encontrada`);
    }
    if (!this.puedeGestionarEntrega(user, orden.recibe_responsable_id)) {
      throw new ForbiddenException(
        'Solo el receptor de la orden puede llenar la nota de entrega',
      );
    }
    if (
      orden.equipos.length > 0 &&
      orden.equipos.every((e) => e.estado === EstadoRecepcion.FINALIZADO)
    ) {
      throw new BadRequestException(
        'La orden ya fue entregada: su nota de entrega no se puede modificar.',
      );
    }

    const numero = dto.numero.trim();
    const otra = await this.prisma.notaEntregaOrden.findUnique({
      where: { numero },
      select: { orden_trabajo_id: true },
    });
    if (otra && otra.orden_trabajo_id !== ordenId) {
      throw new BadRequestException(
        `El número de nota ${numero} ya está registrado en otra orden.`,
      );
    }

    const limpiar = (v?: string) => (v && v.trim() ? v.trim() : null);
    const datos = {
      numero,
      fecha_egreso: this.deFechaIso(dto.fecha_egreso) as Date,
      cliente: dto.cliente.trim(),
      representante: dto.representante.trim(),
      direccion: dto.direccion.trim(),
      telefono: dto.telefono.trim(),
      observaciones: limpiar(dto.observaciones),
      envio_empresa: limpiar(dto.envio_empresa),
      envio_destinatario: limpiar(dto.envio_destinatario),
      envio_ciudad: limpiar(dto.envio_ciudad),
      envio_guia: limpiar(dto.envio_guia),
      envio_fecha: this.deFechaIso(dto.envio_fecha),
      envio_factura_cmee: limpiar(dto.envio_factura_cmee),
      cliente_firma_nombre: limpiar(dto.cliente_firma_nombre),
      cliente_firma_ci: limpiar(dto.cliente_firma_ci),
      cmee_firma_nombre: limpiar(dto.cmee_firma_nombre),
      cmee_firma_ci: limpiar(dto.cmee_firma_ci),
    };
    const filas = dto.equipos.map((e, i) => ({
      orden: i + 1,
      equipo: e.equipo.trim(),
      marca: limpiar(e.marca),
      modelo: limpiar(e.modelo),
      serie_codigo: limpiar(e.serie_codigo),
      accesorios: limpiar(e.accesorios),
      calibracion: e.calibracion ?? null,
      certificado: e.certificado ?? null,
      informe: limpiar(e.informe),
    }));

    await this.prisma.$transaction(async (tx) => {
      const existente = await tx.notaEntregaOrden.findUnique({
        where: { orden_trabajo_id: ordenId },
        select: { id: true },
      });
      if (existente) {
        await tx.notaEntregaOrdenEquipo.deleteMany({
          where: { nota_entrega_id: existente.id },
        });
        await tx.notaEntregaOrden.update({
          where: { id: existente.id },
          data: { ...datos, equipos: { create: filas } },
        });
      } else {
        await tx.notaEntregaOrden.create({
          data: {
            ...datos,
            orden_trabajo_id: ordenId,
            creada_por_id: user?.persona_id ?? null,
            equipos: { create: filas },
          },
        });
      }
    });

    return this.obtenerNotaEntrega(ordenId, user);
  }
}
