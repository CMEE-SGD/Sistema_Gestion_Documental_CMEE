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
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AccessGuard } from '../auth/guards/access.guard';
import { RequireAccess } from '../auth/decorators/access.decorator';
import { EnlacesService } from './enlaces.service';

export class CedulaDto {
  @IsString()
  @IsNotEmpty({ message: 'Ingrese su número de cédula' })
  @MaxLength(20)
  cedula: string;
}

/** Generación de enlaces de firma (requiere sesión y nivel 4). */
@UseGuards(JwtAuthGuard, AccessGuard)
@Controller('inventario')
export class EnlacesController {
  constructor(private readonly enlaces: EnlacesService) {}

  @Post('actas/:id/enlace')
  @RequireAccess('Inventario', 4)
  deActa(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.enlaces.crear('ACTA', id, req.user?.persona_id ?? null);
  }

  @Post('prestamos/:id/enlace')
  @RequireAccess('Inventario', 4)
  dePrestamo(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.enlaces.crear('PRESTAMO', id, req.user?.persona_id ?? null);
  }
}

/** Verificación pública del acta a la que apunta el QR del sello. */
@Controller('publico/actas')
export class VerificacionActaController {
  constructor(private readonly enlaces: EnlacesService) {}

  @Get('verificar/:codigo')
  verificar(@Param('codigo') codigo: string) {
    return this.enlaces.verificar(codigo);
  }
}

/**
 * Página pública de firma: SIN sesión. Cada petición exige el secreto del
 * enlace y la cédula del firmante (ver EnlacesService). Son POST para que la
 * cédula no quede en la dirección ni en los registros del servidor web.
 */
@Controller('publico/firma')
export class FirmaPublicaController {
  constructor(private readonly enlaces: EnlacesService) {}

  @Post(':token/documento')
  @HttpCode(200)
  documento(@Param('token') token: string, @Body() dto: CedulaDto) {
    return this.enlaces.consultar(token, dto.cedula);
  }

  @Post(':token/pdf')
  @HttpCode(200)
  async pdf(@Param('token') token: string, @Body() dto: CedulaDto) {
    const { nombre, pdf } = await this.enlaces.obtenerPdf(token, dto.cedula);
    return new StreamableFile(pdf, { type: 'application/pdf', disposition: `inline; filename="${nombre}.pdf"` });
  }

  @Post(':token/firmar')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  firmar(
    @Param('token') token: string,
    @Body() dto: CedulaDto,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.enlaces.firmar(token, dto.cedula, file);
  }
}
