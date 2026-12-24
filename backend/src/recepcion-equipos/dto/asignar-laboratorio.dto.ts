import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsInt,
  IsOptional,
  ValidateNested,
} from 'class-validator';

class AsignacionLaboratorioDto {
  @IsInt({ message: 'Seleccione un laboratorio' })
  laboratorio_id: number;

  @IsInt()
  @IsOptional()
  sub_area_id?: number;
}

export class AsignarLaboratorioDto {
  // La primera es el laboratorio de este equipo; las demás, el mismo equipo
  // calibrado además en otros laboratorios.
  @IsArray()
  @ArrayMinSize(1, { message: 'Seleccione un laboratorio' })
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AsignacionLaboratorioDto)
  asignaciones: AsignacionLaboratorioDto[];

  @IsDateString()
  @IsOptional()
  fecha_ingreso_laboratorio?: string;
}
