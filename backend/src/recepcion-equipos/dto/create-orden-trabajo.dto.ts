import {
  IsString,
  IsNotEmpty,
  IsInt,
  IsOptional,
  ValidateNested,
  ArrayMinSize,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CreateEquipoRecepcionDto } from './create-equipo-recepcion.dto';

export class CreateOrdenTrabajoDto {
  // RF-28: el número lo asigna el sistema al guardar (OT-AAAA-NNNN). Si llega
  // un valor se ignora; el campo se acepta para no romper clientes antiguos.
  @IsString()
  @IsOptional()
  orden_trabajo_fisica?: string;

  @IsInt()
  @IsNotEmpty({ message: 'Debe seleccionar un cliente' })
  cliente_id: number;

  @IsOptional()
  fecha_ingreso?: string;

  @IsString()
  @IsOptional()
  n_proforma?: string;

  @IsInt()
  @IsOptional()
  proforma_id?: number;

  @IsString()
  @IsOptional()
  observaciones?: string;

  @IsInt()
  @IsOptional()
  recibe_responsable_id?: number;

  @ValidateNested({ each: true })
  @Type(() => CreateEquipoRecepcionDto)
  @ArrayMinSize(1, { message: 'Debe incluir al menos un equipo' })
  equipos: CreateEquipoRecepcionDto[];
}
