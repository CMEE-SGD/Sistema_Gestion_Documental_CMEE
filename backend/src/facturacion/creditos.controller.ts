import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AccessGuard } from '../auth/guards/access.guard';
import { RequireAccess } from '../auth/decorators/access.decorator';
import { ArchivosCredito, CreditosService } from './creditos.service';
import {
  CrearSolicitudCreditoDto,
  ResolverSolicitudCreditoDto,
} from './dto/solicitud-credito.dto';

const ADJUNTOS = FileFieldsInterceptor(
  [
    { name: 'solicitud', maxCount: 1 },
    { name: 'orden_compra', maxCount: 1 },
  ],
  { limits: { fileSize: 10 * 1024 * 1024 } },
);

// El Director puede no tener el módulo financiero: listar y resolver no exigen
// acceso aquí; el servicio comprueba quién es.
@UseGuards(JwtAuthGuard, AccessGuard)
@Controller('facturacion/creditos')
export class CreditosController {
  constructor(private readonly creditos: CreditosService) {}

  @Get()
  listar(@Req() req: any) {
    return this.creditos.listar(req.user);
  }

  @Post()
  @RequireAccess('Gestion Financiera', 4)
  @UseInterceptors(ADJUNTOS)
  crear(
    @Body() dto: CrearSolicitudCreditoDto,
    @UploadedFiles() archivos: ArchivosCredito,
    @Req() req: any,
  ) {
    return this.creditos.crear(dto, archivos, req.user);
  }

  // La pide quien entrega (Recepción), que no tiene el módulo financiero.
  @Post('entrega')
  @RequireAccess('Recepcion Equipos', 4)
  @UseInterceptors(ADJUNTOS)
  solicitarEntrega(
    @Body() dto: CrearSolicitudCreditoDto,
    @UploadedFiles() archivos: ArchivosCredito,
    @Req() req: any,
  ) {
    return this.creditos.solicitarParaEntrega(dto, archivos, req.user);
  }

  @Post(':id/resolver')
  resolver(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolverSolicitudCreditoDto,
    @Req() req: any,
  ) {
    return this.creditos.resolver(id, dto, req.user);
  }
}
