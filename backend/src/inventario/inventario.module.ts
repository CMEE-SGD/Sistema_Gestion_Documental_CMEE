import { Module } from '@nestjs/common';
import { InventarioService } from './inventario.service';
import { InventarioController } from './inventario.controller';
import { ActasService } from './actas.service';
import { ActasController } from './actas.controller';
import { BienesService } from './bienes.service';
import { BienesController, PrestamosController } from './bienes.controller';
import { EnlacesService } from './enlaces.service';
import { EnlacesController, FirmaPublicaController, VerificacionActaController } from './enlaces.controller';

@Module({
  controllers: [
    InventarioController,
    ActasController,
    BienesController,
    PrestamosController,
    EnlacesController,
    FirmaPublicaController,
    VerificacionActaController,
  ],
  providers: [InventarioService, ActasService, BienesService, EnlacesService],
  exports: [InventarioService],
})
export class InventarioModule {}
