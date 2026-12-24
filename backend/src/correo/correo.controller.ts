import {
  BadRequestException,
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

  @Post('proforma/:id')
  @RequireAccess([RECEPCION, FINANCIERO])
  proforma(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.envios.proforma(id, persona(req));
  }

  @Post('orden/:id')
  @RequireAccess([RECEPCION])
  orden(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.envios.orden(id, persona(req));
  }

  @Post('certificado/:id')
  @RequireAccess([RECEPCION])
  certificado(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.envios.certificado(id, persona(req));
  }

  @Post('factura/:id')
  @RequireAccess([FINANCIERO])
  factura(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.envios.factura(id, persona(req));
  }
}
