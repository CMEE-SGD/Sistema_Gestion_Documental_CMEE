import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class NombreAdjuntoDto {
  /** Id del certificado adjunto. */
  @IsInt()
  id: number;

  @IsString()
  @MaxLength(150)
  nombre: string;
}

/** Lo que quien envía cambió al revisar el correo. Sin ello sale el texto propuesto. */
export class EnviarCorreoDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  asunto?: string;

  /** Cuerpo en texto plano; una línea en blanco separa párrafos. */
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  mensaje?: string;

  /** Nombres con los que salen los certificados; el contenido no se toca. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => NombreAdjuntoDto)
  adjuntos?: NombreAdjuntoDto[];
}
