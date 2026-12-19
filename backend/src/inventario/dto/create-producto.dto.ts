import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { UnidadMedida } from '@prisma/client';

// Recorta espacios para que un campo con solo espacios cuente como vacío.
const recortado = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Alta de un producto/insumo del inventario. TODOS los campos son
 * obligatorios (en las cantidades, 0 es válido). El código lo genera el sistema. El stock nunca se edita desde
 * el formulario: si `stock_inicial` es > 0, el servicio crea además un
 * movimiento de ENTRADA en el kardex para que el historial quede completo
 * desde el día uno.
 */
export class CreateProductoDto {
  @Transform(recortado)
  @IsString()
  @IsNotEmpty({ message: 'El nombre es obligatorio' })
  @MaxLength(200)
  nombre: string;

  @Transform(recortado)
  @IsString()
  @IsNotEmpty({ message: 'La descripción es obligatoria' })
  descripcion: string;

  @IsEnum(UnidadMedida, { message: 'La unidad de medida es obligatoria' })
  unidad: UnidadMedida;

  @IsInt({ message: 'La categoría es obligatoria' })
  @Min(1)
  categoria_id: number;

  @IsNumber({}, { message: 'El stock inicial es obligatorio' })
  @Min(0, { message: 'El stock inicial no puede ser negativo' })
  stock_inicial: number;

  @IsNumber({}, { message: 'El stock mínimo es obligatorio' })
  @Min(0, { message: 'El stock mínimo no puede ser negativo' })
  stock_minimo: number;

  @Transform(recortado)
  @IsString()
  @IsNotEmpty({ message: 'La ubicación es obligatoria' })
  @MaxLength(150)
  ubicacion: string;
}
