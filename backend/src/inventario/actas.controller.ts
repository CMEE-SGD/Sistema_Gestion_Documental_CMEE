import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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
import { ActasService } from './actas.service';
import { CreateActaDto } from './dto/acta.dto';

/**
 * Actas de entrega-recepción del inventario. Nivel 1: consultar y firmar las
 * actas propias (el servicio exige ser la persona asignada). Nivel 4: crear y
 * anular.
 */
@UseGuards(JwtAuthGuard, AccessGuard)
@Controller('inventario/actas')
export class ActasController {
  constructor(private readonly actas: ActasService) {}

  @Get()
  @RequireAccess('Inventario', 1)
  findAll() {
    return this.actas.findAll();
  }

  // Declarado antes de ':id' para que no lo capture.
  @Get('firmantes')
  @RequireAccess('Inventario', 4)
  firmantes() {
    return this.actas.firmantes();
  }

  @Get(':id')
  @RequireAccess('Inventario', 1)
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.actas.findOne(id);
  }

  @Get(':id/pdf')
  @RequireAccess('Inventario', 1)
  async pdf(@Param('id', ParseIntPipe) id: number) {
    const { codigo, pdf } = await this.actas.obtenerPdf(id);
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `inline; filename="${codigo}.pdf"`,
    });
  }

  @Post()
  @RequireAccess('Inventario', 4)
  crear(@Body() dto: CreateActaDto, @Req() req: any) {
    return this.actas.crear(dto, req.user?.persona_id ?? null);
  }

  @Post(':id/firmar')
  @RequireAccess('Inventario', 1)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  firmar(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    return this.actas.firmar(id, file, req.user?.persona_id ?? null);
  }

  // El motivo llega en la cabecera X-Motivo, como en el resto de ediciones.
  @Patch(':id/anular')
  @RequireAccess('Inventario', 4)
  anular(@Param('id', ParseIntPipe) id: number, @Headers('x-motivo') motivo?: string) {
    const texto = motivo ? decodeURIComponent(motivo).trim() : '';
    if (!texto) throw new BadRequestException('Indique el motivo de la anulación');
    return this.actas.anular(id, texto);
  }

  // Solo actas no entregadas (sin movimientos de stock). El interceptor de
  // auditoría exige el motivo en X-Motivo.
  @Delete(':id')
  @RequireAccess('Inventario', 4)
  eliminar(@Param('id', ParseIntPipe) id: number) {
    return this.actas.eliminar(id);
  }
}
