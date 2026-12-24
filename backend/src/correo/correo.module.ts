import { Module } from '@nestjs/common';
import { RecepcionEquiposModule } from '../recepcion-equipos/recepcion-equipos.module';
import { CorreoController } from './correo.controller';
import { CorreoService } from './correo.service';
import { EnviosService } from './envios.service';

@Module({
  imports: [RecepcionEquiposModule],
  controllers: [CorreoController],
  providers: [CorreoService, EnviosService],
})
export class CorreoModule {}
