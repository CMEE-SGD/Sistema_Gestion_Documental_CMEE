import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { EstadoRecepcion, EtapaFirma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { HydratedUser } from '../common/helpers/lab-scope';
import { formatearNumeroCertificado } from '../common/helpers/certificado-format';
import { verificarFirmaPdf } from '../common/helpers/pdf-signature';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { notificarResponsablesEquipo } from '../common/helpers/notificar-responsables-equipo';
import { decodificarNombreArchivo } from '../common/helpers/encoding';
import { contarFirmasArchivo, contarFirmasPdf, firmasEnEtapa } from './firmas-por-etapa';
import { marcarProvisional } from './marca-provisional';
import { originalLiberado } from './liberacion';
import { AvisoCalibradoService } from '../correo/aviso-calibrado.service';

function conNumeroFormateado<
  T extends { numero_certificado: number; fecha_subida: Date },
>(certificado: T) {
  return {
    ...certificado,
    numero_certificado_formateado: formatearNumeroCertificado(
      certificado.numero_certificado,
      certificado.fecha_subida,
    ),
  };
}

// Fase A del flujograma: fecha de calibración y fecha de la próxima
// calibración, capturadas al momento de subir el certificado (el laboratorio
// las conoce porque el propio certificado las declara). ''/undefined deja la
// fecha como esté; un valor no parseable se rechaza a propósito (400).
function fechaCalibracionDesdeStr(
  valor: string | undefined,
  campo: string,
): Date | undefined {
  if (valor === undefined || valor === '') return undefined;
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) {
    throw new BadRequestException(`${campo} no es una fecha válida`);
  }
  return d;
}

// Mismo rango de diacríticos combinables (NFD) que ya usa normalizePuesto()
// en recepcion-equipos.service.ts — construido desde códigos numéricos en
// vez de ̀-ͯ literal para que el archivo no dependa de tener esos
// caracteres invisibles pegados en el código fuente.
const REGEX_DIACRITICOS = new RegExp(
  `[${String.fromCharCode(0x0300)}-${String.fromCharCode(0x036f)}]`,
  'g',
);

const TIPOS_DOCUMENTO = ['reporte', 'certificado'] as const;
type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number];

function esTipoDocumentoValido(valor: unknown): valor is TipoDocumento {
  return TIPOS_DOCUMENTO.includes(valor as TipoDocumento);
}

@Injectable()
export class CertificadosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificacionesService: NotificacionesService,
    private readonly avisoCalibrado: AvisoCalibradoService,
  ) {}

  // Un solo PDF por equipo: el laboratorio entrega el reporte y el
  // certificado combinados en un único documento — se guarda en ambos pares
  // de columnas (ruta/nombre de reporte y de certificado) para no tener que
  // migrar el modelo Certificado; firmar() más abajo mantiene ambos pares
  // sincronizados en cada etapa, así que siempre apuntan al mismo archivo.
  async upload(
    file: Express.Multer.File,
    equipoRecepcionId: number,
    user: HydratedUser,
    servicioId?: number,
    fechaCalibracion?: string,
    fechaProximaCalibracion?: string,
  ) {
    const equipo = await this.prisma.equipoRecepcion.findUnique({
      where: { id: equipoRecepcionId },
    });

    if (!equipo) {
      throw new NotFoundException(
        `Equipo con ID ${equipoRecepcionId} no encontrado`,
      );
    }

    if (equipo.estado !== EstadoRecepcion.EN_CALIBRACION) {
      throw new BadRequestException(
        'El equipo no se encuentra en estado de calibración activa',
      );
    }

    if (!servicioId) {
      throw new BadRequestException(
        'Debe seleccionar el procedimiento de calibración',
      );
    }

    const servicio = await this.prisma.servicio.findFirst({
      where: {
        id: servicioId,
        laboratorio_id: equipo.laboratorio_id,
        activo: true,
      },
    });

    if (!servicio) {
      throw new BadRequestException(
        'El procedimiento seleccionado no pertenece al laboratorio del equipo o no está activo',
      );
    }

    const fechaCal = fechaCalibracionDesdeStr(
      fechaCalibracion,
      'Fecha de calibración',
    );
    const fechaProxima = fechaCalibracionDesdeStr(
      fechaProximaCalibracion,
      'Fecha de próxima calibración',
    );

    const personaId = user.persona_id;
    const puesto = user.puesto ?? '';
    const labId: number | null = user.laboratorio_id ?? null;

    if (!user.isGod && !personaId) {
      throw new ForbiddenException(
        'No se pudo determinar la persona asociada a este usuario',
      );
    }

    if (!user.isGod) {
      const n = puesto
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

      const esObservador = n.includes('observador');
      const esTecnico =
        n.includes('tecnico') && !n.includes('observador') && !n.includes('jefe');

      if (esObservador && equipo.laboratorio_id !== labId) {
        throw new ForbiddenException(
          'No tienes permiso para subir certificados a equipos de otro laboratorio',
        );
      }

      if (esTecnico && equipo.tecnico_id !== personaId) {
        throw new ForbiddenException(
          'No tienes permiso para subir certificados a equipos que no te fueron asignados',
        );
      }
    }

    const resultado = await this.prisma.$transaction(async (tx) => {
      const certificado = await tx.certificado.create({
        data: {
          equipo_recepcion_id: equipoRecepcionId,
          ruta_archivo_reporte: file.path,
          nombre_original_reporte: decodificarNombreArchivo(file.originalname),
          ruta_archivo_certificado: file.path,
          nombre_original_certificado: decodificarNombreArchivo(file.originalname),
          tecnico_id: user.isGod ? 1 : personaId,
        },
      });

      await tx.equipoRecepcion.update({
        where: { id: equipoRecepcionId },
        data: {
          estado: EstadoRecepcion.REVISION_OBT,
          servicio_id: servicioId,
          ...(fechaCal !== undefined && { fecha_calibracion: fechaCal }),
          ...(fechaProxima !== undefined && {
            fecha_proxima_calibracion: fechaProxima,
          }),
        },
      });

      await tx.historialEstado.create({
        data: {
          equipo_recepcion_id: equipoRecepcionId,
          estado_anterior: EstadoRecepcion.EN_CALIBRACION,
          estado_nuevo: EstadoRecepcion.REVISION_OBT,
          accion: 'APROBAR',
          realizado_por_id: personaId ?? 1,
        },
      });

      const creado = await tx.certificado.findUnique({
        where: { id: certificado.id },
        include: {
          equipo_recepcion: {
            select: {
              id: true,
              estado: true,
            },
          },
        },
      });

      return creado ? conNumeroFormateado(creado) : creado;
    });

    // Se notifica después de que la transacción ya quedó confirmada en BD —
    // un fallo al notificar nunca debe revertir ni bloquear la subida que ya
    // se registró (ver notificarResponsablesEquipo, que además nunca lanza).
    // Sin esto, el OBT nunca se enteraba de que había un equipo esperando su
    // revisión: firmar() ya notificaba en cada firma, pero upload() —el paso
    // que de verdad transiciona el equipo a REVISION_OBT— nunca lo hacía.
    await notificarResponsablesEquipo(
      this.prisma,
      this.notificacionesService,
      {
        id: equipo.id,
        equipo_descripcion: equipo.equipo_descripcion,
        laboratorio_id: equipo.laboratorio_id,
        tecnico_id: equipo.tecnico_id,
      },
      EstadoRecepcion.REVISION_OBT,
    );
    this.notificacionesService.notificarRecepcionActualizada();

    return resultado;
  }

  private async certificadoParaFirmar(certificadoId: number) {
    const certificado = await this.prisma.certificado.findUnique({
      where: { id: certificadoId },
      include: {
        equipo_recepcion: {
          select: {
            id: true,
            estado: true,
            tecnico_id: true,
            equipo_descripcion: true,
            laboratorio_id: true,
          },
        },
      },
    });

    if (!certificado) {
      throw new NotFoundException(
        `Certificado con ID ${certificadoId} no encontrado`,
      );
    }
    return certificado;
  }

  /** Etapa en la que está el equipo, si a esta persona le toca firmarla. */
  private pasoDeFirma(
    equipo: { estado: EstadoRecepcion; tecnico_id: number | null },
    user: HydratedUser,
  ) {
    const personaId = user.persona_id;
    const puesto = user.puesto ?? '';

    if (!user.isGod && !personaId) {
      throw new ForbiddenException(
        'No se pudo determinar la persona asociada a este usuario',
      );
    }

    const n = Array.from(puesto.toLowerCase().normalize('NFD'))
      .filter((ch) => {
        const code = ch.codePointAt(0) ?? 0;
        return code < 0x0300 || code > 0x036f;
      })
      .join('');

    const esTecnico =
      n.includes('tecnico') && !n.includes('observador') && !n.includes('jefe');
    // Excluye "calidad" — "Jefe Departamento Gestión de la Calidad" también
    // contiene "jefe" y no debe colar como Jefe de Laboratorio.
    const esJefe = n.includes('jefe') && !n.includes('calidad');
    const esDirector = n.includes('director');

    let etapa: EtapaFirma;
    let estadoNuevo: EstadoRecepcion;

    switch (equipo.estado) {
      case EstadoRecepcion.PENDIENTE_FIRMA_TECNICO:
        if (!user.isGod) {
          if (!esTecnico) {
            throw new ForbiddenException(
              'Solo el técnico asignado puede firmar en este paso',
            );
          }
          if (equipo.tecnico_id !== personaId) {
            throw new ForbiddenException(
              'No eres el técnico asignado a este equipo',
            );
          }
        }
        etapa = EtapaFirma.TECNICO;
        estadoNuevo = EstadoRecepcion.REVISION_JEFE;
        break;

      case EstadoRecepcion.REVISION_JEFE:
        if (!user.isGod && !esJefe) {
          throw new ForbiddenException(
            'Solo el Jefe de Laboratorio puede firmar en este paso',
          );
        }
        etapa = EtapaFirma.JEFE;
        estadoNuevo = EstadoRecepcion.REVISION_DIRECTOR;
        break;

      case EstadoRecepcion.REVISION_DIRECTOR:
        if (!user.isGod && !esDirector) {
          throw new ForbiddenException(
            'Solo el Director puede firmar en este paso',
          );
        }
        etapa = EtapaFirma.DIRECTOR;
        estadoNuevo = EstadoRecepcion.LISTO_PARA_ENTREGA;
        break;

      default:
        throw new BadRequestException(
          'Este equipo no se encuentra en un paso que requiera firma digital',
        );
    }

    return { etapa, estadoNuevo, firmanteId: user.isGod ? 1 : (personaId as number) };
  }

  private async avisarAvance(
    equipo: {
      id: number;
      equipo_descripcion: string;
      laboratorio_id: number | null;
      tecnico_id: number | null;
    },
    estadoNuevo: EstadoRecepcion,
  ) {
    await notificarResponsablesEquipo(
      this.prisma,
      this.notificacionesService,
      {
        id: equipo.id,
        equipo_descripcion: equipo.equipo_descripcion,
        laboratorio_id: equipo.laboratorio_id,
        tecnico_id: equipo.tecnico_id,
      },
      estadoNuevo,
    );
    // Aprobó el Director: si era el último equipo, se avisa al cliente. Sin
    // esperar, para que un servidor de correo lento no frene la firma.
    if (estadoNuevo === EstadoRecepcion.LISTO_PARA_ENTREGA) {
      void this.avisoCalibrado.alAprobar(equipo.id);
    }
  }

  /**
   * Firma digitalmente un certificado con un PDF ya firmado en el
   * navegador del firmante (con su .p12 personal) — la clave privada y la
   * contraseña del .p12 nunca llegan al servidor. Reemplaza el "Aprobar"
   * genérico para los tres pasos que realmente firman: técnico que calibró,
   * jefe de laboratorio y director. La firma se verifica criptográficamente
   * aquí; no se confía en que el cliente diga "ya firmé".
   */
  async firmar(
    certificadoId: number,
    file: Express.Multer.File,
    user: HydratedUser,
    seguirFirmando = false,
  ) {
    const certificado = await this.certificadoParaFirmar(certificadoId);
    const equipo = certificado.equipo_recepcion;
    const { etapa, estadoNuevo, firmanteId } = this.pasoDeFirma(equipo, user);

    const pdfBuffer = await fs.promises.readFile(file.path);
    const resultado = verificarFirmaPdf(pdfBuffer);

    if (!resultado.valido || !resultado.certificado) {
      throw new BadRequestException(
        resultado.error || 'La firma digital del PDF no es válida',
      );
    }

    // El PDF nuevo debe ser el actual más una firma: si alguien firma una
    // copia vieja, se perderían las firmas ya puestas.
    const firmasPrevias = await contarFirmasArchivo(certificado.ruta_archivo_certificado);
    if (firmasPrevias > 0 && contarFirmasPdf(pdfBuffer) <= firmasPrevias) {
      throw new BadRequestException(
        'El PDF no conserva las firmas anteriores. Descargue el documento actual, fírmelo y vuelva a subirlo.',
      );
    }

    const hashDocumento = crypto
      .createHash('sha256')
      .update(pdfBuffer)
      .digest('hex');

    // El navegador sube cada versión firmada con un nombre genérico
    // ("certificado_firmado.pdf"). Se guarda en disco con el nombre original
    // que puso el técnico, para que el archivo conserve su nombre en todo el
    // flujo (también en el servidor).
    const rutaFirmada = await this.renombrarConNombreOriginal(
      file.path,
      certificado.nombre_original_certificado,
    );

    const resultadoFirma = await this.prisma.$transaction(async (tx) => {
      // Un solo documento acumula las 3 firmas (técnico, jefe, director) —
      // se actualizan ambos pares de columnas juntos en cada etapa para que
      // siempre sigan apuntando al mismo archivo (ver upload() más arriba).
      // El nombre_original NO se toca acá: el frontend sube cada versión
      // firmada con un nombre genérico ("reporte_firmado.pdf"), y si se
      // guardara tal cual se perdería el nombre real que puso el técnico al
      // subir el documento la primera vez — que es justo lo que debe seguir
      // mostrándose en cada descarga/verificación durante todo el flujo.
      await tx.certificado.update({
        where: { id: certificadoId },
        data: {
          ruta_archivo_reporte: rutaFirmada,
          ruta_archivo_certificado: rutaFirmada,
        },
      });

      const firma = await tx.firmaDigital.create({
        data: {
          certificado_id: certificadoId,
          firmante_id: firmanteId,
          etapa,
          certificado_titular: resultado.certificado!.titular,
          certificado_emisor: resultado.certificado!.emisor,
          certificado_numero_serie: resultado.certificado!.numeroSerie,
          certificado_valido_desde: resultado.certificado!.validoDesde,
          certificado_valido_hasta: resultado.certificado!.validoHasta,
          hash_documento: hashDocumento,
        },
      });

      // Con "firmar y agregar otra" el equipo se queda en su etapa.
      const estadoResultante = seguirFirmando ? equipo.estado : estadoNuevo;

      if (!seguirFirmando) {
        await tx.equipoRecepcion.update({
          where: { id: equipo.id },
          data: { estado: estadoNuevo },
        });
      }

      await tx.historialEstado.create({
        data: {
          equipo_recepcion_id: equipo.id,
          estado_anterior: equipo.estado,
          estado_nuevo: estadoResultante,
          accion: 'APROBAR',
          observaciones: `Firmado digitalmente por ${resultado.certificado!.titular}`,
          realizado_por_id: firmanteId,
        },
      });

      return {
        firma,
        estado_nuevo: estadoResultante,
        completa: !seguirFirmando,
        firmas_en_etapa: await firmasEnEtapa(tx, equipo.id, estadoResultante),
      };
    });

    // Se notifica después de que la transacción de la firma ya quedó
    // confirmada en BD — un fallo al notificar nunca debe revertir ni
    // bloquear la firma que ya se registró (ver notificarResponsablesEquipo,
    // que además nunca lanza).
    if (resultadoFirma.completa) await this.avisarAvance(equipo, estadoNuevo);
    this.notificacionesService.notificarRecepcionActualizada();

    return resultadoFirma;
  }

  /** Pasa a la siguiente etapa sin firmar más, si en esta ya se firmó. */
  async terminarFirmas(certificadoId: number, user: HydratedUser) {
    const { equipo_recepcion: equipo } = await this.certificadoParaFirmar(certificadoId);
    const { estadoNuevo, firmanteId } = this.pasoDeFirma(equipo, user);

    await this.prisma.$transaction(async (tx) => {
      if ((await firmasEnEtapa(tx, equipo.id, equipo.estado)) === 0) {
        throw new BadRequestException('Todavía no se ha firmado en esta etapa');
      }
      await tx.equipoRecepcion.update({
        where: { id: equipo.id },
        data: { estado: estadoNuevo },
      });
      await tx.historialEstado.create({
        data: {
          equipo_recepcion_id: equipo.id,
          estado_anterior: equipo.estado,
          estado_nuevo: estadoNuevo,
          accion: 'APROBAR',
          observaciones: 'Firmas de la etapa completadas',
          realizado_por_id: firmanteId,
        },
      });
    });

    await this.avisarAvance(equipo, estadoNuevo);
    this.notificacionesService.notificarRecepcionActualizada();

    return { estado_nuevo: estadoNuevo };
  }

  /**
   * Renombra el PDF firmado recién subido a "<timestamp>_<nombre original>".
   * Si algo falla, deja el archivo con el nombre con que llegó (la firma no
   * depende del nombre del archivo).
   */
  private async renombrarConNombreOriginal(
    rutaActual: string,
    nombreOriginal: string | null | undefined,
  ): Promise<string> {
    if (!nombreOriginal) return rutaActual;
    let seguro = nombreOriginal
      .replace(/[\\/:*?"<>|\x00-\x1F]/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 180);
    if (!seguro.toLowerCase().endsWith('.pdf')) seguro += '.pdf';
    const destino = path.join(path.dirname(rutaActual), `${Date.now()}_${seguro}`);
    try {
      await fs.promises.rename(rutaActual, destino);
      return destino;
    } catch {
      return rutaActual;
    }
  }

  /**
   * Ruta y nombre original del documento, sin chequeo de permisos. Solo para
   * el enlace temporal de visualización, cuyo permiso ya se verificó al
   * generarlo (ver controller: enlace y ver).
   */
  async rutaDocumento(id: number, tipo: 'reporte' | 'certificado') {
    const certificado = await this.prisma.certificado.findUnique({
      where: { id },
      select: {
        ruta_archivo_reporte: true,
        ruta_archivo_certificado: true,
        nombre_original_reporte: true,
        nombre_original_certificado: true,
      },
    });
    if (!certificado) {
      throw new NotFoundException(`Certificado con ID ${id} no encontrado`);
    }
    return tipo === 'certificado'
      ? {
          filePath: path.resolve(certificado.ruta_archivo_certificado),
          nombreOriginal: certificado.nombre_original_certificado,
        }
      : {
          filePath: path.resolve(certificado.ruta_archivo_reporte),
          nombreOriginal: certificado.nombre_original_reporte,
        };
  }

  // ------------------------------------------------------------------------
  // Control de descargas: cada persona recibe el certificado UNA sola vez; el
  // Jefe del Departamento de Calidad, las veces que quiera.
  // ------------------------------------------------------------------------

  private normalizar(texto: string): string {
    return texto
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  /**
   * ¿Tiene la persona, entre sus puestos ACTIVOS, el de Jefe del Departamento
   * de Calidad? Se revisan todos los puestos (no solo el primero), porque una
   * persona puede tener varios. El administrador del sistema no tiene límite.
   */
  async esJefeCalidad(user: HydratedUser): Promise<boolean> {
    if (user.isGod) return true;
    if (!user.persona_id) return false;
    const puestos = await this.prisma.personaPuesto.findMany({
      where: { persona_id: user.persona_id, activo: true },
      select: { puesto: { select: { nombre: true } } },
    });
    return puestos.some((p) => {
      const n = this.normalizar(p.puesto?.nombre ?? '');
      return n.includes('jefe') && n.includes('calidad');
    });
  }

  private async yaDescargado(certificadoId: number, user: HydratedUser) {
    if (!user.persona_id) return false;
    const previa = await this.prisma.descargaCertificado.findFirst({
      where: { certificado_id: certificadoId, persona_id: user.persona_id },
      select: { id: true },
    });
    return !!previa;
  }

  /** Para el frontend: si puede abrirlo sin límite y si ya usó su única vez. */
  async estadoDescarga(certificadoId: number, user: HydratedUser) {
    const ilimitado = await this.esJefeCalidad(user);
    return {
      ilimitado,
      yaDescargado: ilimitado ? false : await this.yaDescargado(certificadoId, user),
    };
  }

  /**
   * Registra la entrega del PDF. Si la persona ya lo recibió una vez (y no es
   * el Jefe de Calidad), lo rechaza.
   */
  async registrarEntrega(certificadoId: number, user: HydratedUser) {
    const ilimitado = await this.esJefeCalidad(user);
    if (!ilimitado && (await this.yaDescargado(certificadoId, user))) {
      throw new ConflictException(
        'Ya abrió este certificado una vez. Solo el Jefe del Departamento de Calidad puede volver a descargarlo.',
      );
    }
    await this.prisma.descargaCertificado.create({
      data: {
        certificado_id: certificadoId,
        persona_id: user.persona_id ?? null,
        usuario_id: typeof user.id === 'number' && user.id > 0 ? user.id : null,
      },
    });
  }

  /**
   * La descarga directa (sin registro) solo se usa para FIRMAR: se permite al
   * firmante de la etapa actual (técnico asignado, jefe de laboratorio o
   * director, con las mismas reglas que firmar()) y al Jefe de Calidad.
   */
  async autorizarDescargaDirecta(certificadoId: number, user: HydratedUser) {
    if (await this.esJefeCalidad(user)) return;
    const certificado = await this.prisma.certificado.findUnique({
      where: { id: certificadoId },
      select: { equipo_recepcion: { select: { estado: true, tecnico_id: true } } },
    });
    const equipo = certificado?.equipo_recepcion;
    const n = this.normalizar(user.puesto ?? '');
    const esTecnico =
      n.includes('tecnico') && !n.includes('observador') && !n.includes('jefe');
    const esJefe = n.includes('jefe') && !n.includes('calidad');
    const esDirector = n.includes('director');
    const leTocaFirmar =
      (equipo?.estado === EstadoRecepcion.PENDIENTE_FIRMA_TECNICO &&
        esTecnico &&
        equipo.tecnico_id === user.persona_id) ||
      (equipo?.estado === EstadoRecepcion.REVISION_JEFE && esJefe) ||
      (equipo?.estado === EstadoRecepcion.REVISION_DIRECTOR && esDirector);
    if (!leTocaFirmar) {
      throw new ForbiddenException(
        'La descarga directa del certificado solo está disponible para firmarlo. Use "Ver Documento".',
      );
    }
  }

  async download(id: number, tipo: unknown, user: HydratedUser) {
    if (!esTipoDocumentoValido(tipo)) {
      throw new BadRequestException(
        `El parámetro "tipo" debe ser "reporte" o "certificado"`,
      );
    }
    const certificado = await this.prisma.certificado.findUnique({
      where: { id },
      include: {
        equipo_recepcion: {
          select: {
            id: true,
            tecnico_id: true,
            laboratorio_id: true,
          },
        },
      },
    });

    if (!certificado) {
      throw new NotFoundException(`Certificado con ID ${id} no encontrado`);
    }

    const equipo = certificado.equipo_recepcion;

    const personaId = user.persona_id;
    const puesto = user.puesto ?? '';
    const labId: number | null = user.laboratorio_id ?? null;

    // El Jefe del Departamento de Calidad administra los certificados de todos
    // los laboratorios: no se le aplica el límite por laboratorio ni por técnico.
    if (!user.isGod && !(await this.esJefeCalidad(user))) {
      const n = puesto
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

      // Excluye "jefe" de esTecnico — un puesto como "Jefe Técnico de
      // Laboratorio" contiene "tecnico" en el texto, pero quien lo ocupa
      // revisa/firma certificados de CUALQUIER técnico del laboratorio, no
      // solo los que él mismo tuviera asignados (mismo criterio que ya usa
      // firmar() más arriba en este archivo para el paso REVISION_JEFE).
      // Sin esta exclusión, un Jefe con ese título quedaba bloqueado para
      // descargar certificados de equipos que no le fueron asignados a él.
      const esObservador = n.includes('observador');
      const esTecnico =
        n.includes('tecnico') && !n.includes('observador') && !n.includes('jefe');

      if (esObservador && equipo.laboratorio_id !== labId) {
        throw new ForbiddenException(
          'No tienes permiso para ver certificados de otro laboratorio',
        );
      }

      if (esTecnico && equipo.tecnico_id !== personaId) {
        throw new ForbiddenException(
          'No tienes permiso para ver certificados que no te fueron asignados',
        );
      }
    }

    const ruta =
      tipo === 'certificado'
        ? certificado.ruta_archivo_certificado
        : certificado.ruta_archivo_reporte;
    const nombreOriginal =
      tipo === 'certificado'
        ? certificado.nombre_original_certificado
        : certificado.nombre_original_reporte;
    return { filePath: path.resolve(ruta), nombreOriginal };
  }

  /**
   * Con todas las firmas pero sin pago, el original no se abre: solo la copia
   * provisional. El Jefe de Calidad, que administra los certificados, sí puede.
   */
  async exigirOriginalLiberado(id: number, user: HydratedUser) {
    if (await this.esJefeCalidad(user)) return;
    const certificado = await this.prisma.certificado.findUnique({
      where: { id },
      select: { equipo_recepcion: { select: { estado: true, orden_trabajo_id: true } } },
    });
    const equipo = certificado?.equipo_recepcion;
    if (equipo?.estado !== EstadoRecepcion.LISTO_PARA_ENTREGA) return;
    if (await originalLiberado(this.prisma, equipo.orden_trabajo_id)) return;
    throw new ForbiddenException(
      'El certificado original se libera cuando se registre el pago. Mientras tanto use la copia "Provisional".',
    );
  }

  /**
   * Copia con la marca "PROVISIONAL" para que el cliente revise el certificado
   * antes de la entrega. No cuenta como descarga y no modifica el firmado.
   */
  async provisional(id: number, user: HydratedUser) {
    // Mismos límites por laboratorio y por técnico que la descarga.
    const { filePath, nombreOriginal } = await this.download(id, 'certificado', user);
    const certificado = await this.prisma.certificado.findUnique({
      where: { id },
      select: { equipo_recepcion: { select: { estado: true, orden_trabajo_id: true } } },
    });
    if (certificado?.equipo_recepcion.estado !== EstadoRecepcion.LISTO_PARA_ENTREGA) {
      throw new BadRequestException(
        'La copia provisional se genera cuando el certificado ya tiene las firmas y falta entregarlo.',
      );
    }
    if (await originalLiberado(this.prisma, certificado.equipo_recepcion.orden_trabajo_id)) {
      throw new BadRequestException(
        'El certificado original ya está liberado (pago o crédito registrado, o cliente militar): entregue el original.',
      );
    }
    if (!fs.existsSync(filePath)) {
      throw new NotFoundException('El archivo del certificado ya no está disponible en el servidor');
    }
    const contenido = await marcarProvisional(await fs.promises.readFile(filePath));
    return { contenido, nombre: `PROVISIONAL_${nombreOriginal || `certificado_${id}.pdf`}` };
  }

  /**
   * Verificación pública de autenticidad — sin autenticación. Devuelve solo
   * metadatos seguros (nunca la ruta del archivo ni datos personales más
   * allá del nombre del técnico responsable).
   *
   * El listado de `firmas` es la parte fiel al patrón de FirmaEC: su QR, al
   * escanearse, muestra únicamente el nombre del firmante y la fecha de esa
   * firma puntual — no un resumen general del trámite. Como un mismo
   * certificado pasa por 3 firmantes (técnico, jefe, director) que comparten
   * el mismo codigo_verificacion, aquí se listan las 3 firmas reales
   * registradas en FirmaDigital al momento de cada firma, en vez de mostrar
   * solo metadatos genéricos del certificado.
   */
  async verificar(codigo: string) {
    const certificado = await this.prisma.certificado.findUnique({
      where: { codigo_verificacion: codigo },
      select: {
        numero_certificado: true,
        fecha_subida: true,
        // Reporte y certificado son el mismo PDF combinado desde la subida
        // única (ver SubirCertificadoModal); cualquiera de los dos nombres
        // sirve, se usa el del certificado por ser el endpoint "verificar
        // certificado".
        nombre_original_certificado: true,
        equipo_recepcion: {
          select: { equipo_descripcion: true, estado: true },
        },
        firmas: {
          orderBy: { fecha_firma: 'asc' },
          select: {
            etapa: true,
            certificado_titular: true,
            fecha_firma: true,
          },
        },
      },
    });

    if (!certificado) {
      throw new NotFoundException(
        'El código de verificación no corresponde a ningún certificado emitido',
      );
    }

    return {
      valido: true,
      numero_certificado: formatearNumeroCertificado(
        certificado.numero_certificado,
        certificado.fecha_subida,
      ),
      nombre_documento: certificado.nombre_original_certificado,
      equipo: certificado.equipo_recepcion.equipo_descripcion,
      // El QR también va en la copia provisional: la página avisa si el
      // original todavía no salió.
      entregado: certificado.equipo_recepcion.estado === EstadoRecepcion.FINALIZADO,
      firmas: certificado.firmas.map((f) => ({
        etapa: f.etapa,
        // El técnico y el jefe firman el reporte; el director firma el
        // certificado — dos documentos distintos bajo el mismo código.
        documento: f.etapa === EtapaFirma.DIRECTOR ? 'certificado' : 'reporte',
        titular: f.certificado_titular,
        fecha_firma: f.fecha_firma,
      })),
    };
  }

  async findAll(equipoRecepcionId?: number, user?: HydratedUser) {
    const where: Record<string, unknown> = equipoRecepcionId
      ? { equipo_recepcion_id: equipoRecepcionId }
      : {};

    // Mismo criterio de alcance que ya se usa para descargar/subir/firmar
    // certificados (ver download() más arriba): un OBT solo ve certificados
    // de equipos de su propio laboratorio, un técnico solo los suyos. Sin
    // esto, la pestaña de Certificados mostraba TODO el sistema a cualquiera
    // con acceso mínimo de lectura al módulo.
    if (user && !user.isGod) {
      const n = (user.puesto ?? '')
        .toLowerCase()
        .normalize('NFD')
        .replace(REGEX_DIACRITICOS, '');

      const esObservador = n.includes('observador');
      const esTecnico =
        n.includes('tecnico') && !n.includes('observador') && !n.includes('jefe');

      if (esObservador && user.laboratorio_id) {
        where.equipo_recepcion = { laboratorio_id: user.laboratorio_id };
      } else if (esTecnico && user.persona_id) {
        where.tecnico_id = user.persona_id;
      }
    }

    const certificados = await this.prisma.certificado.findMany({
      where,
      orderBy: { fecha_subida: 'desc' },
      include: {
        tecnico: { select: { id: true, nombre: true, apellidos: true } },
        equipo_recepcion: {
          select: {
            id: true,
            estado: true,
            equipo_descripcion: true,
            laboratorio: { select: { id: true, nombre: true } },
            orden_trabajo: {
              select: {
                orden_trabajo_fisica: true,
                cliente: { select: { id: true, nombre: true } },
              },
            },
          },
        },
      },
    });

    return certificados.map(conNumeroFormateado);
  }

  async findOne(id: number) {
    const certificado = await this.prisma.certificado.findUnique({
      where: { id },
      include: {
        equipo_recepcion: {
          select: { id: true, estado: true },
        },
      },
    });

    if (!certificado) {
      throw new NotFoundException(`Certificado con ID ${id} no encontrado`);
    }

    const { id: equipoId, estado } = certificado.equipo_recepcion;
    return {
      ...conNumeroFormateado(certificado),
      firmas_en_etapa: await firmasEnEtapa(this.prisma, equipoId, estado),
    };
  }

  // Elimina el documento de un equipo SOLO mientras está en calibración
  // (EN_CALIBRACION) y únicamente para administración (el endpoint está en
  // nivel 5). Una vez firmado/aprobado, el documento ya forma parte del
  // expediente y no se toca. Borra también las firmas asociadas (defensivo)
  // y los archivos físicos reporte/certificado tras el commit, a mejor
  // esfuerzo: un fallo al borrar el archivo jamás revierte la eliminación
  // ya confirmada en BD (mismo criterio que el rechazo en recepcion-equipos).
  async remove(id: number) {
    const certificado = await this.prisma.certificado.findUnique({
      where: { id },
      include: {
        equipo_recepcion: { select: { estado: true } },
      },
    });

    if (!certificado) {
      throw new NotFoundException(`Certificado con ID ${id} no encontrado`);
    }

    if (
      certificado.equipo_recepcion.estado !== EstadoRecepcion.EN_CALIBRACION
    ) {
      throw new BadRequestException(
        'El documento solo puede eliminarse mientras el equipo está en calibración.',
      );
    }

    const { ruta_archivo_reporte, ruta_archivo_certificado } = certificado;

    await this.prisma.$transaction([
      this.prisma.firmaDigital.deleteMany({
        where: { certificado_id: id },
      }),
      this.prisma.certificado.delete({ where: { id } }),
    ]);

    for (const ruta of [ruta_archivo_reporte, ruta_archivo_certificado]) {
      fs.unlink(ruta, () => {
        /* mejor esfuerzo */
      });
    }

    return { eliminado: true, id };
  }
}
