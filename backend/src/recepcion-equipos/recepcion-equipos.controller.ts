import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Put,
  Param,
  Query,
  Delete,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  ParseIntPipe,
  Req,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { EstadoRecepcion } from '@prisma/client';
import { RecepcionEquiposService, parseVista } from './recepcion-equipos.service';
import { CreateOrdenTrabajoDto } from './dto/create-orden-trabajo.dto';
import { UpdateOrdenTrabajoDto } from './dto/update-orden-trabajo.dto';
import { AsignarTecnicoDto } from './dto/asignar-tecnico.dto';
import { AsignarLaboratorioDto } from './dto/asignar-laboratorio.dto';
import { TransicionEstadoDto } from './dto/transicion-estado.dto';
import { EntregarOrdenDto } from './dto/entregar-orden.dto';
import { CambiarFaseAdminDto } from './dto/cambiar-fase-admin.dto';
import { RegistrarFechasCalibracionDto } from './dto/registrar-fechas-calibracion.dto';
import { GuardarNotaEntregaDto } from './dto/guardar-nota-entrega.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AccessGuard } from '../auth/guards/access.guard';
import { RequireAccess } from '../auth/decorators/access.decorator';
import { SinMotivo } from '../auditoria/sin-motivo.decorator';

@UseGuards(JwtAuthGuard, AccessGuard)
@Controller('recepcion-equipos')
export class RecepcionEquiposController {
  constructor(private readonly recepcionService: RecepcionEquiposService) {}

  @Post()
  @RequireAccess('Recepcion Equipos', 3)
  create(@Body() createDto: CreateOrdenTrabajoDto) {
    return this.recepcionService.create(createDto);
  }

  /**
   * Lista de órdenes con sus equipos. `?vista=` acota cuáles equipos:
   * `activas` (no FINALIZADO, la bandeja), `archivadas` (FINALIZADO) o
   * `todas` (por defecto, sin filtro: el comportamiento de siempre).
   */
  @Get()
  @RequireAccess([
    { app: 'Recepcion Equipos', level: 1 },
    { app: 'Gestion Financiera', level: 1 },
  ])
  findAll(@Req() req: any, @Query('vista') vista?: string) {
    return this.recepcionService.findAll(req.user, parseVista(vista));
  }

  // Debe ir ANTES de ':id': si no, Nest tomaría "resumen" como un id.
  @Get('resumen')
  @RequireAccess([
    { app: 'Recepcion Equipos', level: 1 },
    { app: 'Gestion Financiera', level: 1 },
  ])
  resumen(@Req() req: any) {
    return this.recepcionService.resumen(req.user);
  }

  // Nota de entrega (formato AC1.2.F2-1) de la orden: la guardada y una
  // sugerencia prellenada con los datos de la orden.
  @Get('orden/:id/nota-entrega')
  @RequireAccess([
    { app: 'Recepcion Equipos', level: 1 },
    { app: 'Gestion Financiera', level: 1 },
  ])
  obtenerNotaEntrega(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.recepcionService.obtenerNotaEntrega(id, req.user);
  }

  // Se llena como parte del flujo de entrega (igual que el comprobante), así
  // que va exenta de la exigencia de motivo.
  @Put('orden/:id/nota-entrega')
  @SinMotivo()
  @RequireAccess('Recepcion Equipos', 4)
  guardarNotaEntrega(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: GuardarNotaEntregaDto,
    @Req() req: any,
  ) {
    return this.recepcionService.guardarNotaEntrega(id, dto, req.user);
  }

  @Get(':id')
  @RequireAccess([
    { app: 'Recepcion Equipos', level: 1 },
    { app: 'Gestion Financiera', level: 1 },
  ])
  findOne(@Param('id') id: string, @Req() req: any) {
    return this.recepcionService.findOne(+id, req.user);
  }

  @Get('proforma/:id/pendientes')
  @RequireAccess('Recepcion Equipos', 1)
  equiposPendientes(@Param('id', ParseIntPipe) id: number) {
    return this.recepcionService.equiposPendientesDeProforma(id);
  }

  @Patch(':id')
  @RequireAccess('Recepcion Equipos', 4)
  update(@Param('id') id: string, @Body() updateDto: UpdateOrdenTrabajoDto) {
    return this.recepcionService.update(+id, updateDto);
  }

  // Nivel 3 basta: el servicio comprueba que sea el Jefe de Departamento Técnico.
  @Patch(':id/laboratorio')
  @SinMotivo()
  @RequireAccess('Recepcion Equipos', 3)
  asignarLaboratorio(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AsignarLaboratorioDto,
    @Req() req: any,
  ) {
    return this.recepcionService.asignarLaboratorio(id, dto, req.user);
  }

  @Patch(':id/asignar-tecnico')
  @SinMotivo()
  @RequireAccess('Recepcion Equipos', 4)
  asignarTecnico(
    @Param('id') id: string,
    @Body() dto: AsignarTecnicoDto,
    @Req() req: any,
  ) {
    return this.recepcionService.asignarTecnico(+id, dto, req.user);
  }

  // Fase A: registro de fecha de calibración y próxima calibración. Es un
  // registro de datos del propio flujo (corrección de fechas), no una
  // edición de negocio, así que no exige motivo.
  @Patch(':id/fechas-calibracion')
  @SinMotivo()
  @RequireAccess('Recepcion Equipos', 4)
  registrarFechasCalibracion(
    @Param('id') id: string,
    @Body() dto: RegistrarFechasCalibracionDto,
  ) {
    return this.recepcionService.registrarFechasCalibracion(+id, dto);
  }

  @Patch(':id/transicion-estado')
  @SinMotivo()
  @RequireAccess('Recepcion Equipos', 4)
  transicionEstado(
    @Param('id') id: string,
    @Body() dto: TransicionEstadoDto,
    @Req() req: any,
  ) {
    return this.recepcionService.transicionEstado(+id, dto, req.user);
  }

  // El receptor de la orden sube el comprobante (foto o PDF) y el monto de la
  // orden en la fase "Listo para entrega". Es requisito para finalizar la
  // entrega; la factura hereda estos datos al facturar la orden. Es parte del
  // flujo de entrega (igual que entregar/transicion-estado), así que va exenta
  // de exigencia de motivo.
  @Patch('orden/:id/comprobante')
  @SinMotivo()
  @RequireAccess('Recepcion Equipos', 4)
  @UseInterceptors(
    FileInterceptor('comprobante', {
      storage: memoryStorage(),
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  subirComprobante(
    @Param('id', ParseIntPipe) id: number,
    @Body('monto') monto: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: any,
  ) {
    return this.recepcionService.subirComprobanteOrden(id, file, monto, req.user);
  }

  // Entrega (o rechazo) de la ORDEN COMPLETA de una sola vez. A diferencia de
  // `:id/transicion-estado`, que actúa sobre un único equipo, esta acción es a
  // nivel de orden: la entrega es un hecho único (el comprobante y el cobro ya
  // son por orden), así que todos los equipos deben quedar FINALIZADO juntos.
  // El backend exige que TODOS estén en LISTO_PARA_ENTREGA antes de entregar.
  @Patch('orden/:id/entregar')
  @SinMotivo()
  @RequireAccess('Recepcion Equipos', 4)
  entregarOrden(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EntregarOrdenDto,
    @Req() req: any,
  ) {
    return this.recepcionService.entregarOrden(id, dto, req.user);
  }

  // Cambio manual de fase reservado a administración (nivel 5, el más alto —
  // mismo nivel de borrar una orden): corrige el flujo cuando un usuario
  // avanzó o rechazó por equivocación. El admin elige el estado destino
  // directamente (adelante o atrás), queda trazado en historial_estado y se
  // notifica a quien deba actuar en la nueva fase.
  @Patch(':id/cambiar-fase')
  @SinMotivo()
  @RequireAccess('Recepcion Equipos', 5)
  cambiarFaseAdmin(
    @Param('id') id: string,
    @Body() dto: CambiarFaseAdminDto,
    @Req() req: any,
  ) {
    return this.recepcionService.cambiarFaseAdmin(+id, dto, req.user);
  }

  // Diagnóstico de notificaciones: quién sería notificado para este equipo
  // si llegara a `estado`, sin crear ninguna notificación real. Nivel 5
  // (el más alto) a propósito, solo para administrar/depurar el flujo.
  @Get(':id/notificar-preview')
  @RequireAccess('Recepcion Equipos', 5)
  notificarPreview(
    @Param('id') id: string,
    @Query('estado') estado: EstadoRecepcion,
  ) {
    return this.recepcionService.previsualizarNotificacion(+id, estado);
  }

  @Delete(':id')
  @RequireAccess('Recepcion Equipos', 5)
  remove(@Param('id') id: string) {
    return this.recepcionService.remove(+id);
  }
}
