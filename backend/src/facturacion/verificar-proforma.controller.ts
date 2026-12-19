// Endpoint público (sin sesión) al que apunta el QR del sello de firma de una
// proforma: permite al cliente confirmar su autenticidad.
import { Controller, Get, Param } from '@nestjs/common';
import { FacturacionService } from './facturacion.service';

@Controller('proformas-verificacion')
export class VerificarProformaController {
  constructor(private readonly facturacionService: FacturacionService) {}

  @Get(':codigo')
  verificar(@Param('codigo') codigo: string) {
    return this.facturacionService.verificarProforma(codigo);
  }
}
