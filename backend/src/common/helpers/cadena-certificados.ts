// ¿El certificado del firmante lo emitió una entidad de certificación de
// Ecuador? Sin esta comprobación, cualquiera puede crearse un certificado
// autofirmado con el nombre de otra persona y su firma se vería válida.
//
// Una entidad nueva que aún no esté en la lista se puede agregar sin recompilar,
// apuntando FIRMA_CERTIFICADORAS_EXTRA a un archivo PEM con sus certificados.
//
// No se consulta la revocación (CRL/OCSP).
import { X509Certificate } from 'crypto';
import { readFileSync } from 'fs';
import { CERTIFICADORAS_ECUADOR } from './certificadoras-ecuador';

const MAX_ESLABONES = 5;
let confianza: X509Certificate[] | undefined;

function certificadoras(): X509Certificate[] {
  if (!confianza) {
    confianza = CERTIFICADORAS_ECUADOR.map((b) => new X509Certificate(Buffer.from(b, 'base64')));
    const extra = process.env.FIRMA_CERTIFICADORAS_EXTRA;
    if (extra) {
      const pem = readFileSync(extra, 'utf8');
      for (const bloque of pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? []) {
        confianza.push(new X509Certificate(bloque));
      }
    }
  }
  return confianza;
}

const vigente = (c: X509Certificate, ahora: number) =>
  ahora >= Date.parse(c.validFrom) && ahora <= Date.parse(c.validTo);

/** `emisor` puede emitir certificados, está vigente y de verdad firmó `c`. */
const emitio = (emisor: X509Certificate, c: X509Certificate, ahora: number) =>
  emisor.ca && vigente(emisor, ahora) && c.checkIssued(emisor) && c.verify(emisor.publicKey);

/**
 * Sube desde el certificado del firmante hasta una certificadora reconocida,
 * usando como eslabones intermedios los que vengan dentro de la firma.
 */
export function emitidoPorCertificadora(firmante: Buffer, incluidos: Buffer[]): boolean {
  const ahora = Date.now();
  let actual = new X509Certificate(firmante);
  const intermedios = incluidos.map((der) => new X509Certificate(der));
  for (let n = 0; n < MAX_ESLABONES; n += 1) {
    if (certificadoras().some((ac) => emitio(ac, actual, ahora))) return true;
    const siguiente = intermedios.find(
      (i) => i.fingerprint256 !== actual.fingerprint256 && emitio(i, actual, ahora),
    );
    if (!siguiente) return false;
    actual = siguiente;
  }
  return false;
}
