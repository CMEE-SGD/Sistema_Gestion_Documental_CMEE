import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AccessGuard } from '../auth/guards/access.guard';
import { RequireAccess } from '../auth/decorators/access.decorator';
import { BienesService } from './bienes.service';
import {
  CerrarSinDevolucionDto,
  ComentarioDto,
  CreateBienDto,
  CreatePrestamoDto,
  DevolucionDto,
  InformeDto,
  UpdateBienDto,
} from './dto/bien.dto';

const ARCHIVO_PDF = FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } });
const comoPdf = ({ nombre, pdf }: { nombre: string; pdf: Buffer }) =>
  new StreamableFile(pdf, { type: 'application/pdf', disposition: `inline; filename="${nombre}.pdf"` });
const persona = (req: any): number | null => req.user?.persona_id ?? null;

/**
 * Bienes y equipos. Nivel 1: consultar, firmar lo propio y subir el informe
 * asignado. Nivel 4: registrar bienes, préstamos y devoluciones, y aceptar o
 * rechazar informes. Nivel 5: dar de baja o cerrar por reposición.
 */
@UseGuards(JwtAuthGuard, AccessGuard)
@Controller('inventario/bienes')
export class BienesController {
  constructor(private readonly bienes: BienesService) {}

  @Get()
  @RequireAccess('Inventario', 1)
  findAll() {
    return this.bienes.findBienes();
  }

  // Declarado antes de ':id' para que no lo capture.
  @Get('siguiente-codigo')
  @RequireAccess('Inventario', 4)
  siguienteCodigo() {
    return this.bienes.siguienteCodigoBien();
  }

  @Get(':id')
  @RequireAccess('Inventario', 1)
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.bienes.findBien(id);
  }

  @Post()
  @RequireAccess('Inventario', 4)
  crear(@Body() dto: CreateBienDto) {
    return this.bienes.crearBien(dto);
  }

  @Patch(':id')
  @RequireAccess('Inventario', 4)
  actualizar(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateBienDto) {
    return this.bienes.actualizarBien(id, dto);
  }
}

@UseGuards(JwtAuthGuard, AccessGuard)
@Controller('inventario/prestamos')
export class PrestamosController {
  constructor(private readonly bienes: BienesService) {}

  @Get()
  @RequireAccess('Inventario', 1)
  findAll() {
    return this.bienes.findPrestamos();
  }

  @Get(':id')
  @RequireAccess('Inventario', 1)
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.bienes.findPrestamo(id);
  }

  @Post()
  @RequireAccess('Inventario', 4)
  crear(@Body() dto: CreatePrestamoDto) {
    return this.bienes.crearPrestamo(dto);
  }

  @Get(':id/pdf')
  @RequireAccess('Inventario', 1)
  async pdf(@Param('id', ParseIntPipe) id: number) {
    return comoPdf(await this.bienes.obtenerPdf(id));
  }

  @Post(':id/firmar')
  @RequireAccess('Inventario', 1)
  @UseInterceptors(ARCHIVO_PDF)
  firmar(@Param('id', ParseIntPipe) id: number, @UploadedFile() file: Express.Multer.File, @Req() req: any) {
    return this.bienes.firmar(id, file, persona(req));
  }

  @Patch(':id/anular')
  @RequireAccess('Inventario', 4)
  anular(@Param('id', ParseIntPipe) id: number, @Headers('x-motivo') motivo?: string) {
    const texto = motivo ? decodeURIComponent(motivo).trim() : '';
    if (!texto) throw new BadRequestException('Indique el motivo de la anulación');
    return this.bienes.anular(id, texto);
  }

  @Post(':id/devolucion')
  @RequireAccess('Inventario', 4)
  devolver(@Param('id', ParseIntPipe) id: number, @Body() dto: DevolucionDto) {
    return this.bienes.devolver(id, dto);
  }

  @Post(':id/informe')
  @RequireAccess('Inventario', 1)
  @UseInterceptors(ARCHIVO_PDF)
  informe(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: InformeDto,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    return this.bienes.subirInforme(id, dto, file, persona(req));
  }

  @Get(':id/informes/:informeId/pdf')
  @RequireAccess('Inventario', 1)
  async pdfInforme(@Param('id', ParseIntPipe) id: number, @Param('informeId', ParseIntPipe) informeId: number) {
    return comoPdf(await this.bienes.obtenerPdfInforme(id, informeId));
  }

  @Post(':id/informes/:informeId/aceptar')
  @RequireAccess('Inventario', 4)
  aceptar(@Param('id', ParseIntPipe) id: number, @Param('informeId', ParseIntPipe) informeId: number, @Req() req: any) {
    return this.bienes.aceptarInforme(id, informeId, persona(req));
  }

  @Post(':id/informes/:informeId/rechazar')
  @RequireAccess('Inventario', 4)
  rechazar(
    @Param('id', ParseIntPipe) id: number,
    @Param('informeId', ParseIntPipe) informeId: number,
    @Body() dto: ComentarioDto,
    @Req() req: any,
  ) {
    return this.bienes.rechazarInforme(id, informeId, dto.comentario, persona(req));
  }

  @Post(':id/cerrar')
  @RequireAccess('Inventario', 5)
  cerrar(@Param('id', ParseIntPipe) id: number, @Body() dto: CerrarSinDevolucionDto) {
    return this.bienes.cerrarSinDevolucion(id, dto);
  }
}
