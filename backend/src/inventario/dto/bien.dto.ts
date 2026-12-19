import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { DictamenBien } from '@prisma/client';

const recortado = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
// En un PATCH un campo ausente no se toca; si llega, debe tener valor.
const siLlega = ValidateIf((_obj, value) => value !== undefined);
// Los campos de un formulario multipart llegan como texto.
const aBooleano = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

/** Texto obligatorio, recortado y con largo máximo. */
function Texto(nombre: string, maximo = 2000) {
  return (target: object, key: string) => {
    Transform(recortado)(target, key);
    IsString({ message: `${nombre} es obligatorio` })(target, key);
    IsNotEmpty({ message: `${nombre} es obligatorio` })(target, key);
    MaxLength(maximo)(target, key);
  };
}

export class CreateBienDto {
  @Texto('El nombre', 200) nombre: string;
  @Texto('La descripción') descripcion: string;
  @Texto('La marca', 100) marca: string;
  @Texto('El modelo', 100) modelo: string;
  @Texto('El número de serie', 100) numero_serie: string;
  @Texto('La ubicación', 150) ubicacion: string;
}

export class UpdateBienDto {
  @siLlega @Texto('El nombre', 200) nombre?: string;
  @siLlega @Texto('La descripción') descripcion?: string;
  @siLlega @Texto('La marca', 100) marca?: string;
  @siLlega @Texto('El modelo', 100) modelo?: string;
  @siLlega @Texto('El número de serie', 100) numero_serie?: string;
  @siLlega @Texto('La ubicación', 150) ubicacion?: string;
}

export class CreatePrestamoDto {
  @IsInt({ message: 'Seleccione el bien' }) bien_id: number;
  @Texto('El destino', 200) destino: string;
  @Texto('La condición en que se entrega', 600) condicion_entrega: string;
  @IsInt({ message: 'Seleccione quién autoriza' }) autoriza_id: number;
  @IsInt({ message: 'Seleccione quién entrega' }) entrega_id: number;
  @IsInt({ message: 'Seleccione quién recibe' }) recibe_id: number;
}

export class DevolucionDto {
  @IsInt({ message: 'Seleccione el técnico que revisará el bien' }) tecnico_id: number;
  @Texto('La observación de la devolución') observacion: string;
}

export class InformeDto {
  @IsEnum(DictamenBien, { message: 'Seleccione el dictamen' }) dictamen: DictamenBien;
  @Texto('El estado físico') estado_fisico: string;
  @Texto('El funcionamiento') funcionamiento: string;
  @Texto('Las observaciones') observaciones: string;

  @Transform(aBooleano)
  @IsBoolean({ message: 'Indique si los accesorios están completos' })
  accesorios_completos: boolean;

  @Transform(aBooleano)
  @IsBoolean({ message: 'Indique si el número de serie coincide' })
  serie_coincide: boolean;
}

export class ComentarioDto {
  @Texto('El comentario') comentario: string;
}

export class CerrarSinDevolucionDto {
  @IsIn(['BAJA', 'REPOSICION'], { message: 'Indique si es baja o reposición' })
  resultado: 'BAJA' | 'REPOSICION';

  @Texto('El motivo') comentario: string;
}
