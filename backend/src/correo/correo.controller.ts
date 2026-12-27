import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AccessGuard } from '../auth/guards/access.guard';
import { RequireAccess } from '../auth/decorators/access.decorator';
import { CorreoService } from './correo.service';
import { EnviosService, TIPOS_ENVIO, TipoEnvio } from './envios.service';
import { EnviarCorreoDto } from './dto/enviar-correo.dto';

const RECEPCION = { app: 'Recepcion Equipos', level: 3 };
const FINANCIERO = { app: 'Gestion Financiera', level: 4 };
const persona = (req: any): number | null => req.user?.persona_id ?? null;

@UseGuards(JwtAuthGuard, AccessGuard)
@Controller('correo')
export class CorreoController {
  constructor(
    private readonly envios: EnviosService,
    private readonly correo: CorreoService,
  ) {}

  @Get('estado')
  @RequireAccess([RECEPCION, FINANCIERO])
  estado() {
    return this.correo.estado();
  }

  @Get('historial/:tipo/:id')
  @RequireAccess([RECEPCION, FINANCIERO])
  historial(@Param('tipo') tipo: string, @Param('id', ParseIntPipe) id: number) {
    if (!TIPOS_ENVIO.includes(tipo as TipoEnvio)) throw new BadRequestException('Tipo no válido');
    return this.envios.historial(tipo as TipoEnvio, id);
  }

  @Post('prueba')
  @RequireAccess([RECEPCION, FINANCIERO])
  prueba() {
    return this.envios.prueba();
  }

  @Get('proforma/:id/vista')
  @RequireAccess([RECEPCION, FINANCIERO])
  vistaProforma(@Param('id', ParseIntPipe) id: number) {
    return this.envios.vista('proforma', id);
  }

  @Post('proforma/:id')
  @RequireAccess([RECEPCION, FINANCIERO])
  proforma(@Param('id', ParseIntPipe) id: number, @Body() dto: EnviarCorreoDto, @Req() req: any) {
    return this.envios.enviar('proforma', id, persona(req), dto);
  }

  @Get('orden/:id/vista')
  @RequireAccess([RECEPCION])
  vistaOrden(@Param('id', ParseIntPipe) id: number) {
    return this.envios.vista('orden', id);
  }

  @Post('orden/:id')
  @RequireAccess([RECEPCION])
  orden(@Param('id', ParseIntPipe) id: number, @Body() dto: EnviarCorreoDto, @Req() req: any) {
    return this.envios.enviar('orden', id, persona(req), dto);
  }

  @Get('certificado/:id/vista')
  @RequireAccess([RECEPCION])
  vistaCertificado(@Param('id', ParseIntPipe) id: number) {
    return this.envios.vista('certificado', id);
  }

  @Post('certificado/:id')
  @RequireAccess([RECEPCION])
  certificado(@Param('id', ParseIntPipe) id: number, @Body() dto: EnviarCorreoDto, @Req() req: any) {
    return this.envios.enviar('certificado', id, persona(req), dto);
  }

  @Get('certificados/:id/vista')
  @RequireAccess([RECEPCION])
  vistaCertificados(@Param('id', ParseIntPipe) id: number) {
    return this.envios.vista('certificados', id);
  }

  /** `id` es el de la orden de trabajo. */
  @Post('certificados/:id')
  @RequireAccess([RECEPCION])
  certificados(@Param('id', ParseIntPipe) id: number, @Body() dto: EnviarCorreoDto, @Req() req: any) {
    return this.envios.enviar('certificados', id, persona(req), dto);
  }

  @Get('factura/:id/vista')
  @RequireAccess([FINANCIERO])
  vistaFactura(@Param('id', ParseIntPipe) id: number) {
    return this.envios.vista('factura', id);
  }

  @Post('factura/:id')
  @RequireAccess([FINANCIERO])
  factura(@Param('id', ParseIntPipe) id: number, @Body() dto: EnviarCorreoDto, @Req() req: any) {
    return this.envios.enviar('factura', id, persona(req), dto);
  }
}
