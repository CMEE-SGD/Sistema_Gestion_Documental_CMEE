import { Module } from '@nestjs/common';
import { FacturacionService } from './facturacion.service';
import { CreditosController } from './creditos.controller';
import { CreditosService } from './creditos.service';
import { VerificarProformaController } from './verificar-proforma.controller';
import { FacturacionController } from './facturacion.controller';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';
import { RecepcionEquiposModule } from '../recepcion-equipos/recepcion-equipos.module';

@Module({
  imports: [NotificacionesModule, RecepcionEquiposModule],
  controllers: [FacturacionController, VerificarProformaController, CreditosController],
  providers: [FacturacionService, CreditosService],
  exports: [FacturacionService],
})
export class FacturacionModule {}