import { CedulaValida } from '../../common/helpers/cedula';
import {
  IsString,
  IsNotEmpty,
  IsInt,
  IsOptional,
  ValidateNested,
  ArrayMinSize,
  IsIn,
  MaxLength,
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

  // --- Formato AC1.2.F1-3 ---
  @IsOptional()
  @IsIn(['DIRECTO', 'COURIER'], { message: 'La forma de ingreso debe ser DIRECTO o COURIER' })
  forma_ingreso?: 'DIRECTO' | 'COURIER' | null;

  @IsString()
  @IsOptional()
  @MaxLength(150)
  ingreso_empresa?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  ingreso_guia?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  tiempo_entrega_estimado?: string;

  @IsString()
  @IsOptional()
  @MaxLength(150)
  firma_cliente_nombre?: string;

  @IsString()
  @IsOptional()
  @MaxLength(20)
  @CedulaValida()
  firma_cliente_ci?: string;

  @IsString()
  @IsOptional()
  @MaxLength(150)
  firma_cmee_nombre?: string;

  @IsString()
  @IsOptional()
  @MaxLength(20)
  @CedulaValida()
  firma_cmee_ci?: string;

  @IsInt()
  @IsOptional()
  recibe_responsable_id?: number;

  @ValidateNested({ each: true })
  @Type(() => CreateEquipoRecepcionDto)
  @ArrayMinSize(1, { message: 'Debe incluir al menos un equipo' })
  equipos: CreateEquipoRecepcionDto[];
}
