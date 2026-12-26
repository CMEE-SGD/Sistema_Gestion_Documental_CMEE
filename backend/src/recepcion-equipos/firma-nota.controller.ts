import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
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
import { CedulaDto } from '../inventario/enlaces.controller';
import { FirmaNotaService } from './firma-nota.service';

const ARCHIVO = FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } });
const comoPdf = (pdf: Buffer) =>
  new StreamableFile(pdf, { type: 'application/pdf', disposition: 'inline; filename="nota-de-entrega.pdf"' });

@UseGuards(JwtAuthGuard, AccessGuard)
@Controller('recepcion-equipos/orden/:id/nota-entrega')
export class FirmaNotaController {
  constructor(private readonly firmas: FirmaNotaService) {}

  @Get('firmas')
  @RequireAccess([
    { app: 'Recepcion Equipos', level: 1 },
    { app: 'Gestion Financiera', level: 1 },
  ])
  estado(@Param('id', ParseIntPipe) id: number) {
    return this.firmas.estado(id);
  }

  @Get('pdf-firmado')
  @RequireAccess([
    { app: 'Recepcion Equipos', level: 1 },
    { app: 'Gestion Financiera', level: 1 },
  ])
  async pdf(@Param('id', ParseIntPipe) id: number) {
    return comoPdf(await this.firmas.pdfFirmado(id));
  }

  @Post('firmar')
  @RequireAccess('Recepcion Equipos', 3)
  @UseInterceptors(ARCHIVO)
  firmar(@Param('id', ParseIntPipe) id: number, @UploadedFile() file: Express.Multer.File, @Req() req: any) {
    return this.firmas.firmarCmee(id, file, req.user);
  }

  @Post('enlace-firma')
  @RequireAccess('Recepcion Equipos', 3)
  enlace(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.firmas.crearEnlace(id, req.user);
  }
}

/** Sin sesión: cada petición exige el secreto del enlace y la cédula. */
@Controller('publico/firma-nota/:token')
export class FirmaNotaPublicaController {
  constructor(private readonly firmas: FirmaNotaService) {}

  @Post('documento')
  @HttpCode(200)
  documento(@Param('token') token: string, @Body() dto: CedulaDto) {
    return this.firmas.consultar(token, dto.cedula);
  }

  @Post('pdf')
  @HttpCode(200)
  async pdf(@Param('token') token: string, @Body() dto: CedulaDto) {
    return comoPdf(await this.firmas.pdfPublico(token, dto.cedula));
  }

  @Post('firmar')
  @UseInterceptors(ARCHIVO)
  firmar(@Param('token') token: string, @Body() dto: CedulaDto, @UploadedFile() file: Express.Multer.File) {
    return this.firmas.firmarCliente(token, dto.cedula, file);
  }
}
