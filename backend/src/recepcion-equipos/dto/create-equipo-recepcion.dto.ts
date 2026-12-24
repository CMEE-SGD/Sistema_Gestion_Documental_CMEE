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

  @IsInt()
  @IsNotEmpty({ message: 'Debe asignar el equipo a un laboratorio' })
  laboratorio_id: number;

  // Sub-área interna del laboratorio, para los pocos laboratorios que
  // internamente se dividen en más de una sección (cada una con su propio
  // encargado). Opcional: la inmensa mayoría de laboratorios no la usa.
  @IsInt()
  @IsOptional()
  sub_area_id?: number;

  @IsDateString()
  @IsOptional()
  fecha_ingreso_laboratorio?: string;

  @IsEnum(EstadoRecepcion)
  @IsOptional()
  estado?: EstadoRecepcion;

  // Al CREAR una orden: posición (0, 1, 2…) dentro de `equipos` de la fila
  // principal cuando esta fila es el mismo equipo calibrado en OTRO laboratorio.
  // Debe apuntar a una fila anterior. No se guarda: solo sirve para enlazarlas.
  @IsInt()
  @Min(0)
  @IsOptional()
  equipo_principal_indice?: number;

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
