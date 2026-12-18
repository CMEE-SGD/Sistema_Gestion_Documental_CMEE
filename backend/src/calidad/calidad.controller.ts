import { Controller, Get, Post, Body, Patch, Param, Delete, UseGuards, ParseIntPipe, HttpException, UseInterceptors, UploadedFile, UploadedFiles, InternalServerErrorException, BadRequestException, NotFoundException, Query, Request, Res } from '@nestjs/common';
import { FileInterceptor, FileFieldsInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'crypto';
import { memoryStorage } from 'multer';
import { extname, join } from 'path';
import * as fs from 'fs';
import { CalidadService } from './calidad.service';
import { CreateAuditoriaDto } from './dto/create-auditoria.dto';
import { UpdateAuditoriaDto } from './dto/update-auditoria.dto';
import { CambiarEstadoAuditoriaDto } from './dto/cambiar-estado-auditoria.dto';
import { CreateNcDto } from './dto/create-nc.dto';
import { UpdateNcDto } from './dto/update-nc.dto';
import { CambiarEstadoNcDto } from './dto/cambiar-estado-nc.dto';
import { CreateRiesgoDto } from './dto/create-riesgo.dto';
import { UpdateRiesgoDto } from './dto/update-riesgo.dto';
import { CreateQuejaDto } from './dto/create-queja.dto';
import { UpdateQuejaDto } from './dto/update-queja.dto';
import { CreateTrabajoNoConformeDto } from './dto/create-trabajo-no-conforme.dto';
import { UpdateTrabajoNoConformeDto } from './dto/update-trabajo-no-conforme.dto';

import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AccessGuard } from '../auth/guards/access.guard';
import { RequireAccess } from '../auth/decorators/access.decorator';
import { SinMotivo } from '../auditoria/sin-motivo.decorator';
import { decodificarNombreArchivo } from '../common/helpers/encoding';

/** Documentos de respaldo de un trabajo no conforme: hasta 30 por envío, 25 MB cada uno. */
const MAX_ARCHIVOS_TNC = 30;
const MAX_BYTES_ARCHIVO_TNC = 25 * 1024 * 1024;

// Máximo por corrección, acción correctiva o planificación de auditoría.
const MAX_ARCHIVOS = 30;
// Tope de una sola petición: el plan reparte sus archivos entre varias filas.
const MAX_SUBIDA_PLAN = 1000;

@Controller('calidad')
@UseGuards(JwtAuthGuard, AccessGuard)
export class CalidadController {
  constructor(
    private readonly calidadService: CalidadService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Escribe un archivo en uploads/calidad/{codigoAuditoria}/{subcarpeta} y
   * devuelve la URL pública (/uploads/...) para persistirla en BD.
   */
  private guardarArchivo(file: Express.Multer.File, codigoAuditoria: string, subcarpeta: string): string {
    const original = decodificarNombreArchivo(file.originalname);
    const ext = extname(original);
    // Sin espacios ni # ? %, que romperían el enlace de descarga.
    const name = original.replace(ext, '').replace(/[\s#?%]+/g, '_');
    const filename = `${name}_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`;
    const p = join('.', 'uploads', 'calidad', codigoAuditoria, subcarpeta);
    if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(join(p, filename), file.buffer);
    return `/uploads/calidad/${codigoAuditoria}/${subcarpeta}/${filename}`;
  }

  /**
   * Convierte los campos JSON enviados como string (vía FormData) en objetos.
   */
  private parsearJson(dto: any): any {
    const jsonCampos = ['documentos_referencia', 'equipo_auditor', 'cronograma', 'testificaciones', 'tipo_evaluacion'];
    const data: any = { ...dto };
    for (const campo of jsonCampos) {
      if (typeof data[campo] === 'string') {
        try {
          data[campo] = JSON.parse(data[campo]);
        } catch {
          data[campo] = undefined;
        }
      }
    }
    return data;
  }

  /**
   * Guarda un archivo de NC en uploads/calidad/noconformidades/{año}/{mes}
   * con el nombre NC-{numero}-{DDMMYYYY}{ext} y devuelve su URL pública.
   */
  private guardarArchivoNc(file: Express.Multer.File, numero: string): string {
    const original = decodificarNombreArchivo(file.originalname);
    const ext = extname(original);
    const now = new Date();
    const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const año = now.getFullYear().toString();
    const mes = meses[now.getMonth()];
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const filename = `NC-${numero.replace(/\s+/g, '_')}-${dd}${mm}${now.getFullYear()}-${Date.now()}${ext}`;
    const p = join('.', 'uploads', 'calidad', 'noconformidades', año, mes);
    if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(join(p, filename), file.buffer);
    return `/uploads/calidad/noconformidades/${año}/${mes}/${filename}`;
  }

  /**
   * Guarda un archivo (p.ej. plan de acción) en la carpeta general
   * uploads/calidad/noconformidades/{año}/{mes} y devuelve su URL pública.
   */
  private guardarArchivoGeneral(file: Express.Multer.File): string {
    const original = decodificarNombreArchivo(file.originalname);
    const ext = extname(original);
    // Sin espacios ni # ? %, que romperían el enlace de descarga.
    const name = original.replace(ext, '').replace(/[\s#?%]+/g, '_');
    // Sufijo aleatorio: varios documentos con el mismo nombre no se pisan.
    const filename = `${name}_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`;
    const now = new Date();
    const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const año = now.getFullYear().toString();
    const mes = meses[now.getMonth()];
    const p = join('.', 'uploads', 'calidad', 'noconformidades', año, mes);
    if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(join(p, filename), file.buffer);
    return `/uploads/calidad/noconformidades/${año}/${mes}/${filename}`;
  }

  /**
   * Reparte los archivos subidos entre las correcciones y acciones correctivas:
   * cada fila indica con `archivo_indice` cuál le toca. De lo que ya tenía el
   * plan solo se conservan rutas conocidas, nunca las que invente el cliente.
   */
  private asignarArchivosPlan(plan: any, anterior: any, nuevos: Express.Multer.File[]) {
    const tablas = ['correcciones', 'accionesCorrectivas'] as const;
    const filasDe = (p: any, tabla: string): any[] => (Array.isArray(p?.[tabla]) ? p[tabla] : []);
    // Las filas antiguas guardaban un solo archivo.
    const archivosDe = (f: any): any[] =>
      Array.isArray(f?.archivos) ? f.archivos : f?.archivo ? [{ archivo: f.archivo, archivo_nombre: f.archivo_nombre }] : [];
    const conocidos = new Map<string, string>(
      tablas.flatMap((t) => filasDe(anterior, t)).flatMap(archivosDe).map((a) => [a.archivo, a.archivo_nombre]),
    );
    // Documentos sueltos de planes anteriores al adjunto por fila: se conservan.
    const sueltos: any[] = Array.isArray(anterior.archivos)
      ? anterior.archivos
      : anterior.archivo ? [{ archivo: anterior.archivo, archivo_nombre: anterior.archivo_nombre }] : [];

    const conservadosDe = (f: any) => archivosDe(f).filter((a) => conocidos.has(a?.archivo));
    const nuevosDe = (f: any): Express.Multer.File[] =>
      Array.isArray(f?.archivo_indices) ? f.archivo_indices.map((i: any) => nuevos[i]).filter(Boolean) : [];
    // Se valida todo antes de escribir nada en disco.
    if (tablas.flatMap((t) => filasDe(plan, t)).some((f) => conservadosDe(f).length + nuevosDe(f).length > MAX_ARCHIVOS)) {
      throw new BadRequestException(`Cada corrección o acción correctiva admite hasta ${MAX_ARCHIVOS} archivos`);
    }

    const { archivo: _archivo, archivo_nombre: _nombre, archivos: _archivos, ...resto } = plan;
    const resultado: any = { ...resto };
    if (sueltos.length > 0) resultado.archivos = sueltos;
    for (const tabla of tablas) {
      if (!Array.isArray(plan[tabla])) continue;
      resultado[tabla] = plan[tabla].map((fila: any) => {
        const { archivo: _a, archivo_nombre: _n, archivos: _l, archivo_indices: _i, ...datos } = fila ?? {};
        const archivos = [
          ...conservadosDe(fila).map((a) => ({ archivo: a.archivo, archivo_nombre: conocidos.get(a.archivo) })),
          ...nuevosDe(fila).map((file) => ({ archivo: this.guardarArchivoGeneral(file), archivo_nombre: decodificarNombreArchivo(file.originalname) })),
        ];
        return { ...datos, archivos };
      });
    }
    return resultado;
  }

  private guardarPlanificacion(file: Express.Multer.File, codigoAuditoria: string) {
    return {
      archivo: this.guardarArchivo(file, codigoAuditoria, 'planificaciones'),
      archivo_nombre: decodificarNombreArchivo(file.originalname),
    };
  }

  // ==================== AUDITORÍAS ====================

  @Post('auditorias')
  @RequireAccess('Gestion de Calidad', 5)
  @UseInterceptors(FilesInterceptor('archivo_planificacion', MAX_ARCHIVOS, { storage: memoryStorage() }))
  async createAuditoria(
    @Body() dto: CreateAuditoriaDto,
    @UploadedFiles() files?: Express.Multer.File[],
    @Request() req?: any,
  ) {
    const data: any = this.parsearJson(dto);
    delete data.archivo_planificacion;
    delete data.archivos_conservados;
    if (files?.length) data.archivos_planificacion = files.map((f) => this.guardarPlanificacion(f, data.codigo));
    try {
      return await this.calidadService.createAuditoria(data, req?.user?.persona_id ?? null);
    } catch (error: any) {
      console.error('Error creando auditoría:', error);
      if (error instanceof BadRequestException) throw error;
      if (error.code === 'P2002') throw new BadRequestException(`El código "${data.codigo}" ya existe`);
      if (error.code === 'P2003') throw new BadRequestException('El responsable seleccionado no existe');
      throw new InternalServerErrorException(error?.message || 'Error al crear la auditoría');
    }
  }

  @Get('auditorias')
  @RequireAccess('Gestion de Calidad', 2)
  findAllAuditorias() {
    return this.calidadService.findAllAuditorias();
  }

  /**
   * Control de periodicidad (MC22 22.5.1): la auditoría interna debe repetirse
   * al menos una vez al año sin superar el intervalo de 12 meses.
   * ?margen=90 → días de anticipación para marcar la auditoría como POR_VENCER.
   * Debe declararse antes de `auditorias/:id` para no ser capturada por el :id.
   */
  @Get('auditorias/periodicidad')
  @RequireAccess('Gestion de Calidad', 2)
  periodicidadAuditoria(@Query('margen') margen?: string) {
    const dias = Number(margen);
    return this.calidadService.getPeriodicidadAuditoria(
      Number.isFinite(dias) && dias > 0 ? dias : undefined,
    );
  }

  /**
   * Transición de estado de la auditoría. El estado ya no se edita desde el
   * formulario: pasa por aquí, que valida la máquina de estados y deja el
   * registro en `auditoria_historial` (estado anterior → nuevo, usuario, fecha).
   * `fecha_fin` se acepta en el cierre, que lo exige como guarda.
   */
  @Patch('auditorias/:id/estado')
  @SinMotivo() // transición de flujo: ya lleva sus propias observaciones e historial
  @RequireAccess('Gestion de Calidad', 4)
  async cambiarEstadoAuditoria(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CambiarEstadoAuditoriaDto,
    @Request() req: any,
  ) {
    return this.calidadService.transicionarEstadoAuditoria(id, dto, req.user?.persona_id ?? null);
  }

  @Get('auditorias/:id')
  @RequireAccess('Gestion de Calidad', 2)
  findOneAuditoria(@Param('id', ParseIntPipe) id: number) {
    return this.calidadService.findOneAuditoria(id);
  }

  @Patch('auditorias/:id')
  @RequireAccess('Gestion de Calidad', 4)
  @UseInterceptors(FilesInterceptor('archivo_planificacion', MAX_ARCHIVOS, { storage: memoryStorage() }))
  async updateAuditoria(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateAuditoriaDto, @UploadedFiles() files?: Express.Multer.File[]) {
    const data: any = this.parsearJson(dto);
    delete data.archivo_planificacion;
    if (files?.length || data.archivos_conservados !== undefined) {
      const auditoria = await this.prisma.auditoriaInterna.findUnique({
        where: { id },
        select: { codigo: true, archivo_planificacion: true, archivos_planificacion: true },
      });
      if (!auditoria) throw new NotFoundException('La auditoría no existe');
      const unico = auditoria.archivo_planificacion;
      const previos: any[] = Array.isArray(auditoria.archivos_planificacion)
        ? auditoria.archivos_planificacion
        : unico ? [{ archivo: unico, archivo_nombre: unico.split('/').pop() }] : [];
      let conservar: any;
      try { conservar = JSON.parse(data.archivos_conservados); } catch { conservar = undefined; }
      const conservados = Array.isArray(conservar) ? previos.filter((p) => conservar.includes(p.archivo)) : previos;
      if (conservados.length + (files?.length ?? 0) > MAX_ARCHIVOS) {
        throw new BadRequestException(`La planificación admite hasta ${MAX_ARCHIVOS} archivos`);
      }
      const codigo = data.codigo || auditoria.codigo || 'SIN_CODIGO';
      data.archivos_planificacion = [...conservados, ...(files ?? []).map((f) => this.guardarPlanificacion(f, codigo))];
      data.archivo_planificacion = null;
    }
    delete data.archivos_conservados;
    try {
      return await this.calidadService.updateAuditoria(id, data);
    } catch (error: any) {
      console.error('Error actualizando auditoría:', error);
      if (error instanceof BadRequestException) throw error;
      if (error.code === 'P2002') throw new BadRequestException(`El código "${data.codigo}" ya existe`);
      if (error.code === 'P2003') throw new BadRequestException('El responsable seleccionado no existe');
      throw new InternalServerErrorException(error?.message || 'Error al actualizar la auditoría');
    }
  }

  @Delete('auditorias/:id')
  @RequireAccess('Gestion de Calidad', 5)
  removeAuditoria(@Param('id', ParseIntPipe) id: number) {
    return this.calidadService.removeAuditoria(id);
  }

  // ==================== NO CONFORMIDADES ====================

  @Post('no-conformidades')
  @RequireAccess('Gestion de Calidad', 5)
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage() }))
  async createNc(@Body() dto: CreateNcDto, @UploadedFile() file?: Express.Multer.File, @Request() req?: any) {
    const data: any = { ...dto };
    // La ruta solo la pone el servidor.
    delete data.archivo;
    if (file) data.archivo = this.guardarArchivoNc(file, data.codigo);
    try {
      return await this.calidadService.createNc(data, req?.user?.persona_id ?? null);
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      console.error('Error creando no conformidad:', error);
      if (error.code === 'P2002') throw new BadRequestException(`La no conformidad con número "${data.codigo}" ya existe`);
      if (error.code === 'P2003') throw new BadRequestException('El responsable seleccionado no existe');
      throw new InternalServerErrorException(error?.message || 'Error al crear la no conformidad');
    }
  }

  @Get('no-conformidades')
  @RequireAccess('Gestion de Calidad', 2)
  findAllNcs() {
    return this.calidadService.findAllNcs();
  }

  @Get('auditorias/:auditoriaId/no-conformidades')
  @RequireAccess('Gestion de Calidad', 2)
  findNcsByAuditoria(@Param('auditoriaId', ParseIntPipe) auditoriaId: number) {
    return this.calidadService.findNcsByAuditoria(auditoriaId);
  }

  @Get('no-conformidades/:id')
  @RequireAccess('Gestion de Calidad', 2)
  findOneNc(@Param('id', ParseIntPipe) id: number) {
    return this.calidadService.findOneNc(id);
  }

  @Patch('no-conformidades/:id')
  @RequireAccess('Gestion de Calidad', 4)
  @UseInterceptors(FileFieldsInterceptor([
    { name: 'archivo', maxCount: 1 },
    { name: 'plan_accion_archivo', maxCount: MAX_SUBIDA_PLAN },
  ], { storage: memoryStorage() }))
  async updateNc(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateNcDto,
    @UploadedFiles() files?: { archivo?: Express.Multer.File[]; plan_accion_archivo?: Express.Multer.File[] },
  ) {
    const data: any = { ...dto };
    const nuevos = files?.plan_accion_archivo ?? [];
    // Del cliente solo se acepta '' para eliminar el archivo de la NC.
    data.archivo = data.archivo === '' ? null : undefined;
    if (files?.archivo?.[0] || nuevos.length > 0 || data.plan_accion !== undefined) {
      const nc = await this.prisma.noConformidad.findUnique({
        where: { id },
        select: { codigo: true, plan_accion: true },
      });
      if (!nc) throw new NotFoundException('La no conformidad no existe');
      if (files?.archivo?.[0]) {
        data.archivo = this.guardarArchivoNc(files.archivo[0], data.codigo || nc.codigo);
      }
      if (nuevos.length > 0 || data.plan_accion !== undefined) {
        const anterior: any = nc.plan_accion ?? {};
        const plan: any = typeof data.plan_accion === 'object' && data.plan_accion !== null ? data.plan_accion : anterior;
        data.plan_accion = this.asignarArchivosPlan(plan, anterior, nuevos);
      }
    }
    try {
      return await this.calidadService.updateNc(id, data);
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      console.error('Error actualizando no conformidad:', error);
      if (error.code === 'P2002') throw new BadRequestException(`El número "${data.codigo}" ya existe`);
      if (error.code === 'P2025') throw new NotFoundException('La no conformidad no existe');
      if (error.code === 'P2003') throw new BadRequestException('El responsable seleccionado no existe');
      throw new InternalServerErrorException(error?.message || 'Error al actualizar la no conformidad');
    }
  }

  @Patch('no-conformidades/:id/estado')
  @SinMotivo()
  @RequireAccess('Gestion de Calidad', 4)
  async cambiarEstadoNc(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CambiarEstadoNcDto,
    @Request() req: any,
  ) {
    return this.calidadService.transicionarEstadoNc(id, dto, req.user?.persona_id ?? null);
  }

  @Delete('no-conformidades/:id')
  @RequireAccess('Gestion de Calidad', 5)
  removeNc(@Param('id', ParseIntPipe) id: number) {
    return this.calidadService.removeNc(id);
  }

  // ==================== QUEJAS (AC1.3.F1-3) ====================

  @Post('quejas')
  @RequireAccess('Gestion de Calidad', 5)
  async createQueja(@Body() dto: CreateQuejaDto) {
    try {
      return await this.calidadService.createQueja(dto);
    } catch (error: any) {
      console.error('Error creando queja:', error);
      if (error instanceof BadRequestException) throw error;
      if (error.code === 'P2002') throw new BadRequestException(`El código "${dto.codigo}" ya existe`);
      if (error.code === 'P2003') throw new BadRequestException('El responsable seleccionado no existe');
      throw new InternalServerErrorException(error?.message || 'Error al crear la queja');
    }
  }

  @Get('quejas')
  @RequireAccess('Gestion de Calidad', 2)
  findAllQuejas() {
    return this.calidadService.findAllQuejas();
  }

  @Get('quejas/siguiente-codigo')
  @RequireAccess('Gestion de Calidad', 2)
  siguienteCodigoQueja() {
    return this.calidadService.siguienteNumeroQueja();
  }

  @Get('quejas/:id')
  @RequireAccess('Gestion de Calidad', 2)
  findOneQueja(@Param('id', ParseIntPipe) id: number) {
    return this.calidadService.findOneQueja(id);
  }

  @Patch('quejas/:id')
  @RequireAccess('Gestion de Calidad', 4)
  async updateQueja(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateQuejaDto) {
    try {
      return await this.calidadService.updateQueja(id, dto);
    } catch (error: any) {
      console.error('Error actualizando queja:', error);
      if (error instanceof BadRequestException) throw error;
      if (error.code === 'P2002') throw new BadRequestException(`El código "${dto.codigo}" ya existe`);
      if (error.code === 'P2003') throw new BadRequestException('El responsable seleccionado no existe');
      if (error.code === 'P2025') throw new NotFoundException('La queja no existe');
      throw new InternalServerErrorException(error?.message || 'Error al actualizar la queja');
    }
  }

  @Delete('quejas/:id')
  @RequireAccess('Gestion de Calidad', 5)
  removeQueja(@Param('id', ParseIntPipe) id: number) {
    return this.calidadService.removeQueja(id);
  }

  // ==================== TRABAJOS NO CONFORMES (GD4.1.F1-1) ====================

  @Post('trabajos-no-conformes')
  @RequireAccess('Gestion de Calidad', 5)
  async createTrabajoNoConforme(@Body() dto: CreateTrabajoNoConformeDto) {
    try {
      return await this.calidadService.createTrabajoNoConforme(dto);
    } catch (error: any) {
      console.error('Error creando trabajo no conforme:', error);
      if (error instanceof BadRequestException) throw error;
      if (error.code === 'P2002') throw new BadRequestException(`El código "${dto.codigo}" ya existe`);
      throw new InternalServerErrorException(error?.message || 'Error al crear el trabajo no conforme');
    }
  }

  @Get('trabajos-no-conformes')
  @RequireAccess('Gestion de Calidad', 2)
  findAllTrabajosNoConformes() {
    return this.calidadService.findAllTrabajosNoConformes();
  }

  // Declarado antes de ':id' para que no lo capture.
  @Get('trabajos-no-conformes/siguiente-codigo')
  @RequireAccess('Gestion de Calidad', 2)
  async siguienteCodigoTrabajoNoConforme() {
    return this.calidadService.siguienteNumeroTrabajoNoConforme();
  }

  @Get('trabajos-no-conformes/:id')
  @RequireAccess('Gestion de Calidad', 2)
  findOneTrabajoNoConforme(@Param('id', ParseIntPipe) id: number) {
    return this.calidadService.findOneTrabajoNoConforme(id);
  }

  @Patch('trabajos-no-conformes/:id')
  @RequireAccess('Gestion de Calidad', 4)
  async updateTrabajoNoConforme(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateTrabajoNoConformeDto) {
    try {
      return await this.calidadService.updateTrabajoNoConforme(id, dto);
    } catch (error: any) {
      console.error('Error actualizando trabajo no conforme:', error);
      if (error instanceof NotFoundException) throw error;
      if (error instanceof BadRequestException) throw error;
      if (error.code === 'P2002') throw new BadRequestException(`El código "${dto.codigo}" ya existe`);
      if (error.code === 'P2025') throw new NotFoundException('El trabajo no conforme no existe');
      throw new InternalServerErrorException(error?.message || 'Error al actualizar el trabajo no conforme');
    }
  }

  @Delete('trabajos-no-conformes/:id')
  @RequireAccess('Gestion de Calidad', 5)
  removeTrabajoNoConforme(@Param('id', ParseIntPipe) id: number) {
    return this.calidadService.removeTrabajoNoConforme(id);
  }

  // ---- Documentos de respaldo (sección 4. Seguimiento) ----
  // Se acepta cualquier formato. Para que un archivo subido nunca se ejecute
  // en el navegador (por ejemplo un .html), se guarda en disco SIN extensión
  // y solo se entrega por el endpoint de descarga, como adjunto.

  @Get('trabajos-no-conformes/:id/archivos')
  @RequireAccess('Gestion de Calidad', 2)
  listarArchivosTrabajoNoConforme(@Param('id', ParseIntPipe) id: number) {
    return this.prisma.trabajoNoConformeArchivo.findMany({
      where: { trabajo_no_conforme_id: id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, seccion: true, nombre_original: true, tamano: true, subido_por_id: true, createdAt: true },
    });
  }

  @Post('trabajos-no-conformes/:id/archivos')
  @RequireAccess('Gestion de Calidad', 4)
  @UseInterceptors(
    FilesInterceptor('archivos', MAX_ARCHIVOS_TNC, {
      storage: memoryStorage(),
      limits: { fileSize: MAX_BYTES_ARCHIVO_TNC, files: MAX_ARCHIVOS_TNC },
    }),
  )
  async subirArchivosTrabajoNoConforme(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFiles() files: Express.Multer.File[],
    @Request() req: any,
  ) {
    if (!files?.length) throw new BadRequestException('No se envió ningún archivo');
    const tnc = await this.prisma.trabajoNoConforme.findUnique({ where: { id }, select: { codigo: true, activo: true } });
    if (!tnc || !tnc.activo) throw new NotFoundException('El trabajo no conforme no existe');

    const carpetaCodigo = tnc.codigo.replace(/[^A-Za-z0-9_-]/g, '_');
    const relCarpeta = join('uploads', 'calidad', 'trabajos-no-conformes', carpetaCodigo);
    const absCarpeta = join('.', relCarpeta);
    if (!fs.existsSync(absCarpeta)) fs.mkdirSync(absCarpeta, { recursive: true });

    const usuarioId = typeof req.user?.id === 'number' && req.user.id > 0 ? req.user.id : null;
    const creados: { ruta: string }[] = [];
    try {
      const filas = [];
      for (const file of files) {
        const nombre = (decodificarNombreArchivo(file.originalname) || 'archivo').slice(0, 255);
        const ruta = join(relCarpeta, randomUUID()).split('\\').join('/');
        fs.writeFileSync(join('.', ruta), file.buffer);
        creados.push({ ruta });
        filas.push({ trabajo_no_conforme_id: id, nombre_original: nombre, ruta, tamano: file.size, subido_por_id: usuarioId });
      }
      await this.prisma.trabajoNoConformeArchivo.createMany({ data: filas });
    } catch (error) {
      // Si algo falla, no deja archivos huérfanos en disco.
      for (const c of creados) fs.rmSync(join('.', c.ruta), { force: true });
      throw error;
    }
    return this.listarArchivosTrabajoNoConforme(id);
  }

  @Get('trabajos-no-conformes/:id/archivos/:archivoId/descargar')
  @RequireAccess('Gestion de Calidad', 2)
  async descargarArchivoTrabajoNoConforme(
    @Param('id', ParseIntPipe) id: number,
    @Param('archivoId', ParseIntPipe) archivoId: number,
    @Res() res: any,
  ) {
    const archivo = await this.prisma.trabajoNoConformeArchivo.findFirst({
      where: { id: archivoId, trabajo_no_conforme_id: id },
    });
    if (!archivo) throw new NotFoundException('El archivo no existe');
    const ruta = join('.', archivo.ruta);
    if (!fs.existsSync(ruta)) throw new NotFoundException('El archivo ya no está en el servidor');

    const nombre = archivo.nombre_original;
    const nombreAscii = nombre.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${nombreAscii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`);
    fs.createReadStream(ruta)
      .on('error', () => (res.headersSent ? res.end() : res.status(500).end()))
      .pipe(res);
  }

  @Delete('trabajos-no-conformes/:id/archivos/:archivoId')
  @RequireAccess('Gestion de Calidad', 4)
  async eliminarArchivoTrabajoNoConforme(
    @Param('id', ParseIntPipe) id: number,
    @Param('archivoId', ParseIntPipe) archivoId: number,
  ) {
    const archivo = await this.prisma.trabajoNoConformeArchivo.findFirst({
      where: { id: archivoId, trabajo_no_conforme_id: id },
    });
    if (!archivo) throw new NotFoundException('El archivo no existe');
    await this.prisma.trabajoNoConformeArchivo.delete({ where: { id: archivo.id } });
    fs.rmSync(join('.', archivo.ruta), { force: true });
    return { ok: true };
  }

  // ==================== RIESGOS Y OPORTUNIDADES ====================

  @Post('riesgos')
  @RequireAccess('Gestion de Calidad', 5)
  async createRiesgo(@Body() dto: CreateRiesgoDto) {
    try {
      return await this.calidadService.createRiesgo(dto);
    } catch (error: any) {
      console.error('Error creando riesgo/oportunidad:', error);
      if (error instanceof BadRequestException) throw error;
      if (error.code === 'P2002') throw new BadRequestException(`El código "${dto.codigo}" ya existe`);
      if (error.code === 'P2003') throw new BadRequestException('El responsable seleccionado no existe');
      throw new InternalServerErrorException(error?.message || 'Error al crear el riesgo/oportunidad');
    }
  }

  @Get('riesgos')
  @RequireAccess('Gestion de Calidad', 2)
  findAllRiesgos() {
    return this.calidadService.findAllRiesgos();
  }

  @Get('riesgos/siguiente-codigo')
  @RequireAccess('Gestion de Calidad', 2)
  siguienteCodigoRiesgo(@Query('tipo') tipo: string) {
    return this.calidadService.siguienteNumeroRiesgoEndpoint(
      tipo === 'OPORTUNIDAD' || tipo === 'RIESGO_ENSAYO_APTITUD' ? tipo : 'RIESGO',
    );
  }

  // Antes de riesgos/:id para que no lo capture.
  @Get('riesgos/laboratorios')
  @RequireAccess('Gestion de Calidad', 2)
  laboratoriosRiesgos() {
    return this.calidadService.laboratoriosParaRiesgos();
  }

  @Get('riesgos/:id')
  @RequireAccess('Gestion de Calidad', 2)
  findOneRiesgo(@Param('id', ParseIntPipe) id: number) {
    return this.calidadService.findOneRiesgo(id);
  }

  @Post('riesgos/:id/plan')
  @RequireAccess('Gestion de Calidad', 4)
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage() }))
  async subirPlanRiesgo(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('No se envio ningun archivo');
    const ext = extname(file.originalname || '').toLowerCase();
    if (!['.pdf', '.doc', '.docx', '.xls', '.xlsx'].includes(ext)) {
      throw new BadRequestException('Solo se permiten archivos PDF, Word (.DOC/.DOCX) o Excel (.XLS/.XLSX)');
    }
    const riesgo = await this.prisma.riesgoOportunidad.findUnique({ where: { id }, select: { codigo: true } });
    if (!riesgo) throw new NotFoundException('Riesgo/Oportunidad no encontrado');
    const original = decodificarNombreArchivo(file.originalname);
    // Sin espacios ni # ? %, que romperían el enlace de descarga.
    const name = original.replace(ext, '').replace(/[\s#?%]+/g, '_');
    const filename = `${name}_${Date.now()}${ext}`;
    const p = join('.', 'uploads', 'calidad', 'riesgos', riesgo.codigo);
    if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(join(p, filename), file.buffer);
    const url = `/uploads/calidad/riesgos/${riesgo.codigo}/${filename}`;
    return this.prisma.riesgoOportunidad.update({
      where: { id },
      data: { plan_archivo: url, plan_nombre: original },
    });
  }

  @Delete('riesgos/:id/plan')
  @RequireAccess('Gestion de Calidad', 4)
  async eliminarPlanRiesgo(@Param('id', ParseIntPipe) id: number) {
    await this.prisma.riesgoOportunidad.update({
      where: { id },
      data: { plan_archivo: null, plan_nombre: null },
    });
    return { ok: true };
  }

  @Patch('riesgos/:id')
  @RequireAccess('Gestion de Calidad', 4)
  async updateRiesgo(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateRiesgoDto) {
    try {
      return await this.calidadService.updateRiesgo(id, dto);
    } catch (error: any) {
      console.error('Error actualizando riesgo/oportunidad:', error);
      if (error instanceof BadRequestException) throw error;
      if (error.code === 'P2002') throw new BadRequestException(`El código "${dto.codigo}" ya existe`);
      if (error.code === 'P2003') throw new BadRequestException('El responsable seleccionado no existe');
      if (error.code === 'P2025') throw new NotFoundException('El riesgo/oportunidad no existe');
      throw new InternalServerErrorException(error?.message || 'Error al actualizar el riesgo/oportunidad');
    }
  }

  @Delete('riesgos/:id')
  @RequireAccess('Gestion de Calidad', 5)
  removeRiesgo(@Param('id', ParseIntPipe) id: number) {
    return this.calidadService.removeRiesgo(id);
  }
}
