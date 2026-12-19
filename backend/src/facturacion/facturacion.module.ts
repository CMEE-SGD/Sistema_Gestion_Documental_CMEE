import { Module } from '@nestjs/common';
import { FacturacionService } from './facturacion.service';
import { VerificarProformaController } from './verificar-proforma.controller';
import { FacturacionController } from './facturacion.controller';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';

@Module({
  imports: [NotificacionesModule],
  controllers: [FacturacionController, VerificarProformaController],
  providers: [FacturacionService],
  exports: [FacturacionService],
})
export class FacturacionModule {}