import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsOptional,
  IsBoolean,
  IsEmail,
  IsIn,
  Matches,
  MaxLength,
} from 'class-validator';
import { TipoCliente } from '@prisma/client';
import { PROVINCIAS_ECUADOR } from '../provincias';

export class CreateClienteInstitucionalDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre del cliente o institución es obligatorio' })
  @MaxLength(200)
  nombre: string;

  // Obligatorio (RF-14): cédula de 10 dígitos o RUC de 13.
  @IsString()
  @IsNotEmpty({ message: 'El RUC o la cédula es obligatorio' })
  @Matches(/^\d{10}(\d{3})?$/, {
    message: 'El RUC debe tener 13 dígitos o la cédula 10 dígitos, solo números',
  })
  ruc: string;

  @IsString()
  @IsNotEmpty({ message: 'El representante es obligatorio' })
  @MaxLength(150)
  representante: string;

  @IsString()
  @IsNotEmpty({ message: 'La dirección es obligatoria' })
  @MaxLength(250)
  direccion: string;

  @IsOptional()
  @IsIn(PROVINCIAS_ECUADOR, { message: 'La provincia no es válida' })
  provincia?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  ciudad?: string;

  @IsString()
  @IsNotEmpty({ message: 'El teléfono es obligatorio' })
  @MaxLength(20)
  telefono: string;

  // Obligatorio (RF-14): a este correo se envían proformas, certificados y facturas.
  @IsNotEmpty({ message: 'El correo electrónico es obligatorio' })
  @IsEmail({}, { message: 'El correo electrónico no tiene un formato válido' })
  @MaxLength(150)
  email: string;

  @IsEnum(TipoCliente)
  @IsOptional()
  tipo?: TipoCliente;

  @IsBoolean()
  @IsOptional()
  activo?: boolean;
}
