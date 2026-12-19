// Controles comunes de las firmas electrónicas del inventario (actas de
// consumibles, actas de préstamo de bienes e informes técnicos).
import { BadRequestException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { findByteRange } from '@signpdf/utils';
import { verificarFirmaPdf } from '../common/helpers/pdf-signature';

/** Código corto (cabe en un QR pequeño) e imposible de adivinar. */
export const nuevoCodigoVerificacion = () => randomBytes(10).toString('hex');

export const PERSONA_FIRMANTE = {
  select: { id: true, grado: true, nombre: true, apellidos: true, cedula_identidad: true },
};

/**
 * node-forge entrega los nombres UTF-8 de un certificado sin decodificar
 * ("CÃ¡rdenas"). Se decodifican; si el texto no era UTF-8 se deja igual.
 */
export const textoCertificado = (t: string) => {
  if ([...t].some((c) => c.charCodeAt(0) > 255)) return t; // ya es Unicode
  const decodificado = Buffer.from(t, 'latin1').toString('utf8');
  return decodificado.includes('�') ? t : decodificado;
};

const normalizar = (t: string) =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

/** ¿El titular del certificado contiene todos los apellidos de la persona? */
export const titularCoincide = (titular: string, apellidos: string) => {
  const enCertificado = new Set(normalizar(titular).split(/[^A-Z0-9]+/));
  const partes = normalizar(apellidos).split(/[^A-Z0-9]+/).filter(Boolean);
  return partes.length > 0 && partes.every((p) => enCertificado.has(p));
};

/**
 * Comprueba un PDF firmado:
 *  - todas sus firmas son válidas y el certificado está vigente;
 *  - la última firma cubre el archivo completo (nada agregado después);
 *  - si se indica `firmasEsperadas`, hay exactamente ese número;
 *  - si se indica `anterior`, es ese mismo documento más una firma nueva.
 * Devuelve los datos del último certificado y la huella del archivo.
 */
export function comprobarPdfFirmado(
  archivo: Express.Multer.File | undefined,
  opciones: { firmasEsperadas?: number; anterior?: Uint8Array | null } = {},
) {
  if (!archivo?.buffer?.length) throw new BadRequestException('Falta el PDF firmado');
  const pdf = archivo.buffer;
  if (pdf.subarray(0, 5).toString() !== '%PDF-') {
    throw new BadRequestException('El archivo no es un PDF');
  }
  const resultado = verificarFirmaPdf(pdf);
  if (!resultado.valido || !resultado.certificado) {
    throw new BadRequestException(resultado.error || 'La firma digital del PDF no es válida');
  }
  const rangosFirmas = findByteRange(pdf).byteRangeStrings;
  const total = rangosFirmas.length;
  if (opciones.firmasEsperadas !== undefined && total !== opciones.firmasEsperadas) {
    throw new BadRequestException(
      `El documento debe tener ${opciones.firmasEsperadas} firma(s) y tiene ${total}.`,
    );
  }
  const rangos = rangosFirmas[total - 1].match(/\d+/g)!.map(Number);
  if (rangos[2] + rangos[3] !== pdf.length) {
    throw new BadRequestException('El documento tiene contenido agregado después de la firma.');
  }
  if (opciones.anterior) {
    const anterior = Buffer.from(opciones.anterior);
    if (pdf.length <= anterior.length || !pdf.subarray(0, anterior.length).equals(anterior)) {
      throw new BadRequestException(
        'El documento no corresponde a la versión ya firmada. Firme sobre la versión que entrega el sistema.',
      );
    }
  }
  const cert = resultado.certificado;
  return {
    pdf,
    certificado: {
      titular: textoCertificado(cert.titular).slice(0, 200),
      emisor: textoCertificado(cert.emisor).slice(0, 200),
      numeroSerie: cert.numeroSerie.slice(0, 100),
    },
    hash: createHash('sha256').update(pdf).digest('hex'),
  };
}
