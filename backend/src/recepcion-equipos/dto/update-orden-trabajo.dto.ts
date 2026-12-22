import { CedulaValida } from '../../common/helpers/cedula';
import {
  IsArray,
  IsIn,
  IsInt,
  MaxLength,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { UpdateEquipoRecepcionDto } from './update-equipo-recepcion.dto';

/**
 * Actualización de una orden de trabajo (administrador): campos de cabecera
 * (mismo conjunto que al crear) más el detalle `equipos`, que permite editar
 * los datos de los equipos existentes (los que traen `id`), agregar nuevos y
 * eliminar los indicados en `equipos_eliminar`. Un equipo que simplemente no
 * viene en `equipos` NO se elimina (la lista del formulario puede estar
 * filtrada por rol/laboratorio). Ver update() en el servicio.
 */
export class UpdateOrdenTrabajoDto {
  @IsString()
  @IsOptional()
  orden_trabajo_fisica?: string;

  @IsInt()
  @IsOptional()
  cliente_id?: number;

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

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => UpdateEquipoRecepcionDto)
  equipos?: UpdateEquipoRecepcionDto[];

  // Ids de los equipos que el usuario quitó de la orden en el formulario.
  @IsArray()
  @IsOptional()
  @IsInt({ each: true })
  equipos_eliminar?: number[];
}