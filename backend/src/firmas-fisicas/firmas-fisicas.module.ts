import { Module } from '@nestjs/common';
import { FirmasFisicasController } from './firmas-fisicas.controller';
import { FirmasFisicasService } from './firmas-fisicas.service';

@Module({
  controllers: [FirmasFisicasController],
  providers: [FirmasFisicasService],
})
export class FirmasFisicasModule {}
