import {
  Controller,
  Get,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AccessGuard } from '../auth/guards/access.guard';
import { RequireAccess } from '../auth/decorators/access.decorator';
import { decodificarNombreArchivo } from '../common/helpers/encoding';
import { PrismaService } from '../prisma/prisma.service';
import { borrarArchivosFoto, fotosMinimas, guardarArchivoFoto } from './fotos';

const UN_DIA = 24 * 60 * 60 * 1000;

@UseGuards(JwtAuthGuard, AccessGuard)
@Controller('recepcion-equipos/fotos')
export class FotosEquipoController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('configuracion')
  @RequireAccess('Recepcion Equipos', 1)
  configuracion() {
    return { minimo: fotosMinimas() };
  }

  @Post()
  @RequireAccess('Recepcion Equipos', 3)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } }))
  async subir(@UploadedFile() file: Express.Multer.File | undefined, @Req() req: any) {
    const archivo = await guardarArchivoFoto(file?.buffer);
    await this.limpiarSueltas();
    return this.prisma.fotoEquipo.create({
      data: {
        archivo,
        nombre_original: decodificarNombreArchivo(file!.originalname).slice(0, 255),
        subido_por_id: req.user?.persona_id ?? null,
      },
      select: { id: true, archivo: true, nombre_original: true },
    });
  }

  /** Borra las fotos subidas hace más de un día que ninguna orden guardó. */
  private async limpiarSueltas() {
    const viejas = await this.prisma.fotoEquipo.findMany({
      where: { equipo_id: null, createdAt: { lt: new Date(Date.now() - UN_DIA) } },
      select: { id: true, archivo: true },
    });
    if (!viejas.length) return;
    await this.prisma.fotoEquipo.deleteMany({ where: { id: { in: viejas.map((f) => f.id) } } });
    await borrarArchivosFoto(viejas);
  }
}
