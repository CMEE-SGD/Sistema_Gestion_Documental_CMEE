import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { UnidadMedida } from '@prisma/client';

// Recorta espacios para que un campo con solo espacios cuente como vacío.
const recortado = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// En un PATCH un campo ausente no se toca; si llega, debe tener valor.
const siLlega = ValidateIf((_obj, value) => value !== undefined);

/**
 * Actualización de un producto del inventario. No incluye stock: el stock
 * solo cambia mediante movimientos (entradas, salidas y ajustes) para que
 * el kardex quede siempre completo. `stock_inicial` tampoco aplica aquí.
 */
export class UpdateProductoDto {
  @siLlega
  @Transform(recortado)
  @IsString()
  @IsNotEmpty({ message: 'El nombre no puede quedar vacío' })
  @MaxLength(200)
  nombre?: string;

  @siLlega
  @Transform(recortado)
  @IsString()
  @IsNotEmpty({ message: 'La descripción no puede quedar vacía' })
  descripcion?: string;

  @siLlega
  @IsEnum(UnidadMedida, { message: 'La unidad de medida es obligatoria' })
  unidad?: UnidadMedida;

  @siLlega
  @IsInt({ message: 'La categoría es obligatoria' })
  @Min(1)
  categoria_id?: number;

  @siLlega
  @IsNumber({}, { message: 'El stock mínimo es obligatorio' })
  @Min(0, { message: 'El stock mínimo no puede ser negativo' })
  stock_minimo?: number;

  @siLlega
  @Transform(recortado)
  @IsString()
  @IsNotEmpty({ message: 'La ubicación no puede quedar vacía' })
  @MaxLength(150)
  ubicacion?: string;

  @siLlega
  @IsBoolean()
  activo?: boolean;
}
