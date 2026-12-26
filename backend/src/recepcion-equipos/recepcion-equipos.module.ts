import { Module } from '@nestjs/common';
import { RecepcionEquiposService } from './recepcion-equipos.service';
import { RecepcionEquiposController } from './recepcion-equipos.controller';
import { FirmaOrdenController, FirmaOrdenPublicaController, VerificarOrdenController } from './firma-orden.controller';
import { FirmaOrdenService } from './firma-orden.service';
import { FirmaNotaController, FirmaNotaPublicaController } from './firma-nota.controller';
import { FirmaNotaService } from './firma-nota.service';
import { FotosEquipoController } from './fotos.controller';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';

@Module({
  imports: [NotificacionesModule],
  controllers: [FotosEquipoController, RecepcionEquiposController, FirmaOrdenController, FirmaOrdenPublicaController, VerificarOrdenController, FirmaNotaController, FirmaNotaPublicaController],
  providers: [RecepcionEquiposService, FirmaOrdenService, FirmaNotaService],
  exports: [FirmaOrdenService, RecepcionEquiposService],
})
export class RecepcionEquiposModule {}
