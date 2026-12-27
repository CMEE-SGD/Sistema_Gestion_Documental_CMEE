import {
  Controller,
  Delete,
  Get,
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
import { FirmasFisicasService } from './firmas-fisicas.service';

const VER = [
  { app: 'Recepcion Equipos', level: 1 },
  { app: 'Gestion Financiera', level: 1 },
];
const REGISTRAR = [
  { app: 'Recepcion Equipos', level: 3 },
  { app: 'Gestion Financiera', level: 4 },
];

@UseGuards(JwtAuthGuard, AccessGuard)
@Controller('firmas-fisicas')
export class FirmasFisicasController {
  constructor(private readonly firmas: FirmasFisicasService) {}

  /** Qué documentos de la orden faltan por firmar antes de entregar. */
  @Get('orden/:id/entrega')
  @RequireAccess(VER)
  entrega(@Param('id', ParseIntPipe) id: number) {
    return this.firmas.entrega(id);
  }

  @Get(':tipo/:id')
  @RequireAccess(VER)
  estado(@Param('tipo') tipo: string, @Param('id', ParseIntPipe) id: number) {
    return this.firmas.estado(tipo, id);
  }

  @Get(':tipo/:id/archivo')
  @RequireAccess(VER)
  async archivo(@Param('tipo') tipo: string, @Param('id', ParseIntPipe) id: number) {
    const doc = await this.firmas.archivo(tipo, id);
    return new StreamableFile(Buffer.from(doc.contenido), {
      type: doc.mime,
      disposition: `inline; filename*=UTF-8''${encodeURIComponent(doc.nombre_original)}`,
    });
  }

  @Post(':tipo/:id')
  @RequireAccess(REGISTRAR)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  guardar(
    @Param('tipo') tipo: string,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    return this.firmas.guardar(tipo, id, file, req.user?.persona_id ?? null);
  }

  @Delete(':tipo/:id')
  @RequireAccess(REGISTRAR)
  quitar(@Param('tipo') tipo: string, @Param('id', ParseIntPipe) id: number) {
    return this.firmas.quitar(tipo, id);
  }
}
