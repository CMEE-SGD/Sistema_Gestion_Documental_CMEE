import {
  IsString,
  IsNotEmpty,
  IsInt,
  IsOptional,
  IsEnum,
  IsDateString,
  IsIn,
  IsArray,
  ArrayMaxSize,
  Min,
} from 'class-validator';
import { EstadoRecepcion } from '@prisma/client';

export class CreateEquipoRecepcionDto {
  @IsString()
  @IsNotEmpty({ message: 'La descripción del equipo es obligatoria' })
  equipo_descripcion: string;

  @IsString()
  @IsOptional()
  codigo_serie?: string;

  @IsString()
  @IsOptional()
  codigo_cmee?: string;

  @IsString()
  @IsOptional()
  marca?: string;

  @IsString()
  @IsOptional()
  modelo?: string;

  @IsString()
  @IsOptional()
  accesorios?: string;

  @IsString()
  @IsOptional()
  requerimientos_calibracion?: string;

  @IsOptional()
  @IsIn(['GENERAL', 'ESPECIFICO'], { message: 'El tipo de requerimiento debe ser GENERAL o ESPECIFICO' })
  tipo_requerimiento?: 'GENERAL' | 'ESPECIFICO' | null;

  @IsEnum(EstadoRecepcion)
  @IsOptional()
  estado?: EstadoRecepcion;

  // Posición del ítem de la proforma que corresponde a este equipo (RF-01).
  @IsInt()
  @Min(1)
  @IsOptional()
  proforma_item?: number;

  // Ids de las fotos (ya subidas) del equipo. Ver recepcion-equipos/fotos.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsInt({ each: true })
  foto_ids?: number[];
}
