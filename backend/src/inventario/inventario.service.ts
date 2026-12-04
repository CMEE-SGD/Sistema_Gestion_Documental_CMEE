import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TipoMovimientoInventario } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { conCodigoUnico, prefijoDeCategoria, siguienteCodigo } from './codigos';
import { CreateProductoDto } from './dto/create-producto.dto';
import { UpdateProductoDto } from './dto/update-producto.dto';
import { CreateCategoriaDto, UpdateCategoriaDto } from './dto/create-categoria.dto';
import { CreateMovimientoDto } from './dto/create-movimiento.dto';

/** Nivel de la aplicación 'Inventario' exigido para ajustar el stock a la baja. */
export const NIVEL_AJUSTE_A_BAJA = 5;

export interface FiltrosProductos {
  q?: string;
  categoria_id?: number;
  bajo_stock?: boolean;
  inactivos?: boolean;
}

export interface FiltrosMovimientos {
  producto_id?: number;
  tipo?: TipoMovimientoInventario;
  desde?: string;
  hasta?: string;
}

/**
 * Inventario de insumos y materiales del centro. El stock vive
 * denormalizado en `productos.stock_actual` y CADA cambio se registra como
 * movimiento de kardex en la misma transacción, con snapshot del stock
 * anterior/posterior. Las salidas validan stock suficiente y los ajustes
 * usan bloqueo optimista, de modo que nunca queda stock negativo.
 *
 * Módulo independiente: la integración con Egresos (compras → entradas) y
 * con órdenes de trabajo (consumos → salidas) es una extensión futura.
 */
@Injectable()
export class InventarioService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------------------
  // Productos
  // ---------------------------------------------------------------------------

  async findAll(filtros: FiltrosProductos) {
    const q = filtros.q?.trim();
    const productos = await this.prisma.producto.findMany({
      where: {
        // Por defecto solo activos; `inactivos=true` muestra el histórico completo.
        ...(filtros.inactivos ? {} : { activo: true }),
        ...(filtros.categoria_id && Number.isFinite(filtros.categoria_id)
          ? { categoria_id: filtros.categoria_id }
          : {}),
        ...(q
          ? {
              OR: [
                { codigo: { contains: q, mode: 'insensitive' } },
                { nombre: { contains: q, mode: 'insensitive' } },
                { descripcion: { contains: q, mode: 'insensitive' } },
                { ubicacion: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: { categoria: { select: { id: true, nombre: true } } },
      orderBy: { nombre: 'asc' },
    });

    // Prisma no permite comparar dos columnas en el `where`, así que el
    // filtro de "bajo stock" se aplica en memoria: es un catálogo de
    // centenas de ítems como máximo, no de millones.
    if (filtros.bajo_stock) {
      return productos.filter((p) => this.esBajoStock(p.stock_actual, p.stock_minimo));
    }
    return productos;
  }

  async findOne(id: number) {
    const producto = await this.prisma.producto.findUnique({
      where: { id },
      include: {
        categoria: { select: { id: true, nombre: true } },
        movimientos: {
          orderBy: { fecha: 'desc' },
          take: 20,
          include: {
            registrado_por: { select: { nombre: true, apellidos: true } },
          },
        },
      },
    });
    if (!producto) throw new NotFoundException('Producto no encontrado');
    return producto;
  }

  /** Código que tomaría el siguiente producto de la categoría. */
  async siguienteCodigoProducto(categoriaId: number) {
    const categoria = await this.prisma.categoriaInsumo.findUnique({ where: { id: categoriaId } });
    if (!categoria) throw new BadRequestException('La categoría indicada no existe');
    return { codigo: await this.generarCodigo(this.prisma, categoria.nombre) };
  }

  private async generarCodigo(db: Prisma.TransactionClient, categoria: string) {
    const prefijo = prefijoDeCategoria(categoria);
    const existentes = await db.producto.findMany({
      where: { codigo: { startsWith: prefijo, mode: 'insensitive' } },
      select: { codigo: true },
    });
    return siguienteCodigo(prefijo, existentes.map((p) => p.codigo));
  }

  async crear(dto: CreateProductoDto, personaId: number | null) {
    const categoria = await this.prisma.categoriaInsumo.findUnique({
      where: { id: dto.categoria_id },
    });
    if (!categoria) throw new BadRequestException('La categoría indicada no existe');

    const stockInicial = dto.stock_inicial;
    if (!Number.isFinite(stockInicial) || stockInicial < 0) {
      throw new BadRequestException('El stock inicial no es válido');
    }

    // Alta + movimiento inicial en la misma transacción: o todo o nada.
    return conCodigoUnico(() => this.prisma.$transaction(async (tx) => {
      const producto = await tx.producto.create({
        data: {
          codigo: await this.generarCodigo(tx, categoria.nombre),
          nombre: dto.nombre.trim(),
          descripcion: dto.descripcion.trim(),
          unidad: dto.unidad,
          categoria_id: dto.categoria_id,
          stock_actual: stockInicial,
          stock_minimo: dto.stock_minimo,
          ubicacion: dto.ubicacion.trim(),
          fecha_ultimo_mov: stockInicial > 0 ? new Date() : null,
        },
      });

      if (stockInicial > 0) {
        await tx.movimientoInventario.create({
          data: {
            producto_id: producto.id,
            tipo: 'ENTRADA',
            motivo: 'OTRO',
            cantidad: stockInicial,
            stock_anterior: 0,
            stock_posterior: stockInicial,
            descripcion: 'Stock inicial al crear el producto',
            registrado_por_id: personaId,
          },
        });
      }

      return producto;
    }));
  }

  async actualizar(id: number, dto: UpdateProductoDto) {
    const producto = await this.prisma.producto.findUnique({ where: { id } });
    if (!producto) throw new NotFoundException('Producto no encontrado');

    if (dto.categoria_id !== undefined) {
      const categoria = await this.prisma.categoriaInsumo.findUnique({
        where: { id: dto.categoria_id },
      });
      if (!categoria) throw new BadRequestException('La categoría indicada no existe');
    }

    const data: Prisma.ProductoUncheckedUpdateInput = {};
    if (dto.nombre !== undefined) {
      if (!dto.nombre.trim()) throw new BadRequestException('El nombre no puede quedar vacío');
      data.nombre = dto.nombre.trim();
    }
    if (dto.descripcion !== undefined) data.descripcion = dto.descripcion.trim() || null;
    if (dto.unidad !== undefined) data.unidad = dto.unidad;
    if (dto.categoria_id !== undefined) data.categoria_id = dto.categoria_id;
    if (dto.stock_minimo !== undefined) data.stock_minimo = dto.stock_minimo;
    if (dto.ubicacion !== undefined) data.ubicacion = dto.ubicacion.trim() || null;
    if (dto.activo !== undefined) data.activo = dto.activo;

    return this.prisma.producto.update({ where: { id }, data });
  }

  /**
   * Baja lógica: el producto deja de aparecer en los listados pero su
   * historial de movimientos se conserva siempre (auditoría).
   */
  async eliminar(id: number) {
    const producto = await this.prisma.producto.findUnique({ where: { id } });
    if (!producto) throw new NotFoundException('Producto no encontrado');
    if (!producto.activo) return producto;
    return this.prisma.producto.update({ where: { id }, data: { activo: false } });
  }

  // ---------------------------------------------------------------------------
  // Categorías
  // ---------------------------------------------------------------------------

  findCategorias() {
    return this.prisma.categoriaInsumo.findMany({
      where: { activo: true },
      include: { _count: { select: { productos: true } } },
      orderBy: { nombre: 'asc' },
    });
  }

  async crearCategoria(dto: CreateCategoriaDto) {
    const nombre = dto.nombre.trim();
    if (!nombre) throw new BadRequestException('El nombre de la categoría es obligatorio');
    const existente = await this.prisma.categoriaInsumo.findUnique({ where: { nombre } });
    if (existente) {
      throw new BadRequestException(`Ya existe la categoría "${nombre}"`);
    }
    return this.prisma.categoriaInsumo.create({ data: { nombre } });
  }

  async actualizarCategoria(id: number, dto: UpdateCategoriaDto) {
    const categoria = await this.prisma.categoriaInsumo.findUnique({ where: { id } });
    if (!categoria) throw new NotFoundException('Categoría no encontrada');

    const data: Prisma.CategoriaInsumoUpdateInput = {};
    if (dto.nombre !== undefined) {
      const nombre = dto.nombre.trim();
      if (!nombre) throw new BadRequestException('El nombre de la categoría no puede quedar vacío');
      if (nombre !== categoria.nombre) {
        const duplicada = await this.prisma.categoriaInsumo.findUnique({ where: { nombre } });
        if (duplicada) {
          throw new BadRequestException(`Ya existe la categoría "${nombre}"`);
        }
      }
      data.nombre = nombre;
    }
    if (dto.activo !== undefined) data.activo = dto.activo;

    return this.prisma.categoriaInsumo.update({ where: { id }, data });
  }

  // ---------------------------------------------------------------------------
  // Movimientos (kardex)
  // ---------------------------------------------------------------------------

  findAllMovimientos(filtros: FiltrosMovimientos) {
    const fecha: Prisma.DateTimeFilter = {};
    if (filtros.desde) fecha.gte = new Date(filtros.desde);
    if (filtros.hasta) {
      // `hasta` llega como YYYY-MM-DD: incluye todo el día.
      const fin = new Date(filtros.hasta);
      fin.setUTCHours(23, 59, 59, 999);
      fecha.lte = fin;
    }

    return this.prisma.movimientoInventario.findMany({
      where: {
        ...(filtros.producto_id && Number.isFinite(filtros.producto_id)
          ? { producto_id: filtros.producto_id }
          : {}),
        ...(filtros.tipo ? { tipo: filtros.tipo } : {}),
        ...(filtros.desde || filtros.hasta ? { fecha } : {}),
      },
      include: {
        producto: { select: { id: true, codigo: true, nombre: true, unidad: true } },
        registrado_por: { select: { nombre: true, apellidos: true } },
      },
      orderBy: { fecha: 'desc' },
    });
  }

  /**
   * Registra una ENTRADA o un AJUSTE y actualiza el stock en la MISMA
   * transacción. Las SALIDAS no se registran aquí: solo existen como resultado
   * de un acta de entrega-recepción con sus tres firmas (ActasService), para
   * que ningún bien salga de bodega sin respaldo.
   *
   * Concurrency: las ENTRADAS usan `increment` atómico; los AJUSTES comparan
   * el stock leído contra el actual (bloqueo optimista) y fallan con un
   * mensaje claro si hubo movimiento concurrente.
   */
  async registrarMovimiento(
    dto: CreateMovimientoDto,
    personaId: number | null,
    user?: { id: number; isGod?: boolean },
  ) {
    if (dto.tipo === 'SALIDA') {
      throw new BadRequestException(
        'Las salidas se registran con un acta de entrega-recepción firmada (Inventario → Actas de entrega).',
      );
    }
    const cantidad = Number(dto.cantidad);
    if (!Number.isFinite(cantidad) || cantidad < 0) {
      throw new BadRequestException('La cantidad no es válida');
    }
    if (dto.tipo !== 'AJUSTE' && cantidad <= 0) {
      throw new BadRequestException('La cantidad debe ser mayor a 0');
    }

    const puedeBajarStock = await this.puedeAjustarABaja(user);

    return this.prisma.$transaction(async (tx) => {
      const producto = await tx.producto.findUnique({
        where: { id: dto.producto_id },
      });
      if (!producto) throw new NotFoundException('Producto no encontrado');
      if (!producto.activo) {
        throw new BadRequestException('No se pueden registrar movimientos de un producto inactivo');
      }
      // Un ajuste que reduce la existencia la saca sin acta ni firmas: queda
      // reservado al nivel más alto del módulo.
      if (dto.tipo === 'AJUSTE' && cantidad < Number(producto.stock_actual) && !puedeBajarStock) {
        throw new ForbiddenException(
          `Solo el nivel ${NIVEL_AJUSTE_A_BAJA} de Inventario puede registrar un ajuste que reduzca el stock.`,
        );
      }

      let stockAnterior: number;
      let stockPosterior: number;

      if (dto.tipo === 'ENTRADA') {
        await tx.producto.update({
          where: { id: producto.id },
          data: { stock_actual: { increment: cantidad }, fecha_ultimo_mov: new Date() },
        });
        const actualizado = await tx.producto.findUnique({
          where: { id: producto.id },
          select: { stock_actual: true },
        });
        stockPosterior = Number(actualizado?.stock_actual ?? 0);
        stockAnterior = stockPosterior - cantidad;
      } else {
        // AJUSTE: `cantidad` es el stock resultante del conteo físico.
        const ajuste = await tx.producto.updateMany({
          where: { id: producto.id, stock_actual: producto.stock_actual },
          data: { stock_actual: cantidad, fecha_ultimo_mov: new Date() },
        });
        if (ajuste.count === 0) {
          throw new BadRequestException(
            'El stock cambió mientras registrabas el ajuste; vuelve a verificar el conteo',
          );
        }
        stockAnterior = Number(producto.stock_actual);
        stockPosterior = cantidad;
      }

      // En el kardex, `cantidad` es SIEMPRE la magnitud del cambio
      // (en ajustes, la diferencia entre conteo y stock anterior).
      const deltaMovimiento = Math.abs(stockPosterior - stockAnterior);

      return tx.movimientoInventario.create({
        data: {
          producto_id: producto.id,
          tipo: dto.tipo,
          motivo: dto.motivo,
          cantidad: deltaMovimiento,
          stock_anterior: stockAnterior,
          stock_posterior: stockPosterior,
          descripcion: dto.descripcion?.trim() || null,
          registrado_por_id: personaId,
        },
        include: {
          producto: { select: { id: true, codigo: true, nombre: true, unidad: true } },
          registrado_por: { select: { nombre: true, apellidos: true } },
        },
      });
    });
  }

  /** ¿Tiene el usuario el nivel necesario para ajustar el stock a la baja? */
  private async puedeAjustarABaja(user?: { id: number; isGod?: boolean }) {
    if (!user) return false;
    if (user.isGod === true) return true;
    const asignaciones = await this.prisma.grupoAplicacion.count({
      where: {
        aplicacion: { nombre: 'Inventario' },
        nivel: { gte: NIVEL_AJUSTE_A_BAJA },
        grupo: { usuarios: { some: { id: user.id } } },
      },
    });
    return asignaciones > 0;
  }

  // ---------------------------------------------------------------------------
  // Alertas de stock mínimo
  // ---------------------------------------------------------------------------

  /**
   * Productos activos cuyo stock está por debajo (o igual) del mínimo.
   * Solo aplican los productos con un mínimo configurado (> 0): los que
   * tienen mínimo 0 significan "sin control de mínimo" y no alertan.
   */
  async alertas() {
    const productos = await this.prisma.producto.findMany({
      where: { activo: true },
      select: {
        id: true,
        codigo: true,
        nombre: true,
        unidad: true,
        ubicacion: true,
        stock_actual: true,
        stock_minimo: true,
      },
      orderBy: { nombre: 'asc' },
    });
    const bajos = productos.filter((p) => this.esBajoStock(p.stock_actual, p.stock_minimo));
    return { total: bajos.length, productos: bajos };
  }

  private esBajoStock(stockActual: unknown, stockMinimo: unknown): boolean {
    const minimo = Number(stockMinimo);
    if (!Number.isFinite(minimo) || minimo <= 0) return false;
    return Number(stockActual) <= minimo;
  }
}
