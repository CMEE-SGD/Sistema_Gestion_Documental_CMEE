import { Module } from '@nestjs/common';
import { RecepcionEquiposService } from './recepcion-equipos.service';
import { RecepcionEquiposController } from './recepcion-equipos.controller';
import { FirmaOrdenController, FirmaOrdenPublicaController, VerificarOrdenController } from './firma-orden.controller';
import { FirmaOrdenService } from './firma-orden.service';
import { FotosEquipoController } from './fotos.controller';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';

@Module({
  imports: [NotificacionesModule],
  controllers: [FotosEquipoController, RecepcionEquiposController, FirmaOrdenController, FirmaOrdenPublicaController, VerificarOrdenController],
  providers: [RecepcionEquiposService, FirmaOrdenService],
  exports: [FirmaOrdenService],
})
export class RecepcionEquiposModule {}
