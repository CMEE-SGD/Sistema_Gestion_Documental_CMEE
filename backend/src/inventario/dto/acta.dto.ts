import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { MotivoMovimiento } from '@prisma/client';

/** Motivos que justifican una SALIDA (compra y ajuste no aplican a un acta). */
export const MOTIVOS_ACTA: MotivoMovimiento[] = [
  'CONSUMO_LABORATORIO',
  'MERMA',
  'DEVOLUCION',
  'OTRO',
];

/** Máximo de renglones: el documento es de una sola hoja. */
export const MAX_RENGLONES_ACTA = 15;

export class ActaDetalleDto {
  @IsInt({ message: 'Seleccione el producto' })
  @Min(1)
  producto_id: number;

  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'Cantidad no válida' })
  @Min(0.001, { message: 'La cantidad debe ser mayor a 0' })
  cantidad: number;
}

export class CreateActaDto {
  @IsIn(MOTIVOS_ACTA, { message: 'Seleccione el motivo de la entrega' })
  motivo: MotivoMovimiento;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'El destino es obligatorio' })
  @MaxLength(200)
  destino: string;

  @IsInt({ message: 'Seleccione quién autoriza' })
  autoriza_id: number;

  @IsInt({ message: 'Seleccione quién entrega' })
  entrega_id: number;

  @IsInt({ message: 'Seleccione quién recibe' })
  recibe_id: number;

  @IsArray()
  @ArrayMinSize(1, { message: 'Agregue al menos un producto' })
  @ArrayMaxSize(MAX_RENGLONES_ACTA, { message: `Máximo ${MAX_RENGLONES_ACTA} productos por acta` })
  @ValidateNested({ each: true })
  @Type(() => ActaDetalleDto)
  detalles: ActaDetalleDto[];
}
