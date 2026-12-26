import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';

export class CrearSolicitudCreditoDto {
  @Type(() => Number)
  @IsInt()
  orden_trabajo_id: number;

  @Type(() => Number)
  // 30 días también se solicita: todo pago pendiente al entregar lo aprueba el Director.
  @IsIn([30, 60, 90, 120], { message: 'El plazo debe ser de 30, 60, 90 o 120 días.' })
  plazo_dias: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  orden_compra_numero?: string;
}

export class ResolverSolicitudCreditoDto {
  @IsIn(['APROBADA', 'RECHAZADA'])
  decision: 'APROBADA' | 'RECHAZADA';

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observacion?: string;
}
