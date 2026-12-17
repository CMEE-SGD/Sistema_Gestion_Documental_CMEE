import { IsString, IsNotEmpty, IsOptional, IsInt, IsEnum, IsDateString, IsBoolean, Matches, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { TipoAuditoria, EstadoAuditoria, MotivoAuditoriaAdicional } from '@prisma/client';

export class CreateAuditoriaDto {
  // Lo escribe quien registra la auditoría. También da nombre a la carpeta de
  // sus archivos, por eso no admite barras ni caracteres de ruta.
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'El código de la auditoría es obligatorio' })
  @MaxLength(50, { message: 'El código no puede superar 50 caracteres' })
  @Matches(/^[A-Za-z0-9][A-Za-z0-9 ._-]*$/, {
    message: 'El código solo puede tener letras, números, espacios, puntos, guiones y guion bajo',
  })
  codigo: string;

  @IsEnum(TipoAuditoria)
  @IsOptional()
  tipo?: TipoAuditoria;

  @IsString()
  @IsOptional()
  alcance?: string;

  @IsDateString()
  @IsNotEmpty()
  fecha_inicio: string;

  @IsDateString()
  @IsOptional()
  fecha_fin?: string;

  @IsInt()
  @IsOptional()
  // El formulario es multipart: '' significa "sin persona del sistema".
  @Transform(({ value }) => (value === '' ? null : value ? Number(value) : value))
  responsable_id?: number | null;

  @IsString()
  @IsOptional()
  @MaxLength(150)
  responsable_nombre?: string;

  @IsEnum(EstadoAuditoria)
  @IsOptional()
  estado?: EstadoAuditoria;

  @IsString()
  @IsOptional()
  descripcion?: string;

  @IsString()
  @IsOptional()
  objeto?: string;

  @IsOptional()
  documentos_referencia?: any;

  @IsString()
  @IsOptional()
  responsable_auditoria?: string;

  @IsOptional()
  equipo_auditor?: any;

  @IsOptional()
  cronograma?: any;

  @IsOptional()
  testificaciones?: any;

  @IsString()
  @IsOptional()
  observaciones?: string;

  // ===== Auditoría adicional (MC22 22.5.2) =====
  // Complementa a las auditorías programadas. El backend exige motivo cuando
  // adicional = true, y lo rechaza en auditorías externas.

  @IsBoolean()
  @IsOptional()
  @Transform(({ value }) => (value === true || value === 'true' ? true : value === false || value === 'false' ? false : value))
  adicional?: boolean;

  @IsEnum(MotivoAuditoriaAdicional)
  @IsOptional()
  motivo_adicional?: MotivoAuditoriaAdicional;

  @IsString()
  @IsOptional()
  detalle_adicional?: string;

  @IsString()
  @IsOptional()
  nombre_oec?: string;

  @IsString()
  @IsOptional()
  expediente_nro?: string;

  @IsString()
  @IsOptional()
  tipo_oec?: string;

  @IsString()
  @IsOptional()
  email_oec?: string;

  @IsString()
  @IsOptional()
  ciudad_pais?: string;

  @IsString()
  @IsOptional()
  telefono_oec?: string;

  @IsString()
  @IsOptional()
  direccion_oficina?: string;

  @IsString()
  @IsOptional()
  localizaciones_criticas?: string;

  @IsString()
  @IsOptional()
  persona_contacto?: string;

  @IsString()
  @IsOptional()
  norma_acreditacion?: string;

  @IsString()
  @IsOptional()
  actividades_evaluacion?: string;

  @IsOptional()
  tipo_evaluacion?: any;

  @IsString()
  @IsOptional()
  fecha_evaluacion_anterior?: string;

  @IsString()
  @IsOptional()
  fecha_testificacion?: string;

  @IsString()
  @IsOptional()
  localizaciones_evaluacion?: string;

  @IsString()
  @IsOptional()
  idioma_evaluacion?: string;

  @IsDateString()
  @IsOptional()
  fecha_elaboracion?: string;

  @IsString()
  @IsOptional()
  elaborado_por?: string;

  @IsString()
  @IsOptional()
  archivo_planificacion?: string;

  // JSON con las rutas de planificación que se mantienen al editar.
  @IsString()
  @IsOptional()
  archivos_conservados?: string;
}
