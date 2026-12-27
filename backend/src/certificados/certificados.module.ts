import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import * as path from 'path';
import * as fs from 'fs';
import { CertificadosController } from './certificados.controller';
import { CertificadosService } from './certificados.service';
import { AvisoCalibradoService } from '../correo/aviso-calibrado.service';
import { CorreoService } from '../correo/correo.service';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';
import { decodificarNombreArchivo } from '../common/helpers/encoding';

const UPLOAD_DIR = path.resolve('./uploads/certificados');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

@Module({
  imports: [
    NotificacionesModule,
    MulterModule.register({
      storage: diskStorage({
        destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
        filename: (_req, file, cb) => {
          const timestamp = Date.now();
          const safeName = decodificarNombreArchivo(file.originalname).replace(/\s+/g, '_');
          cb(null, `${timestamp}_${safeName}`);
        },
      }),
      // Los certificados siempre se sirven como application/pdf (ver
      // certificados.controller.ts download()) y los mensajes de error del
      // controller ya prometen "PDF" al usuario — esto lo hace real.
      fileFilter: (_req, file, cb) => cb(null, file.mimetype === 'application/pdf'),
      limits: { fileSize: 15 * 1024 * 1024 }, // 15MB
    }),
  ],
  controllers: [CertificadosController],
  providers: [CertificadosService, CorreoService, AvisoCalibradoService],
})
export class CertificadosModule {}
