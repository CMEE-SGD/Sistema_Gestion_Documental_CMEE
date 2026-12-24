import * as forge from 'node-forge';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { verificarFirmaPdf } from './pdf-signature';

function crear(cn: string, emisor?: { cert: forge.pki.Certificate; privateKey: forge.pki.rsa.PrivateKey }) {
  const claves = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = claves.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  cert.setSubject([{ name: 'commonName', value: cn }]);
  cert.setIssuer((emisor?.cert ?? cert).subject.attributes);
  cert.setExtensions([{ name: 'basicConstraints', cA: !emisor }]);
  cert.sign(emisor?.privateKey ?? claves.privateKey, forge.md.sha256.create());
  return { cert, privateKey: claves.privateKey };
}

const raiz = crear('Raíz de prueba');
const { cert: certificado, privateKey } = crear('Ana de prueba', raiz);

/** PDF mínimo con una firma PKCS#7 en su hueco, como los que se suben. */
function firmar(texto: string) {
  const HUECO = 4000;
  const armar = (a: number, b: number, c: number) => {
    const n = (v: number) => String(v).padStart(6, '0');
    return `%PDF-1.4\n% ${texto}\n/ByteRange [0 ${n(a)} ${n(b)} ${n(c)}]\n`;
  };
  const largo = armar(0, 0, 0).length;
  const cola = '\n%%EOF';
  const cabecera = armar(largo, largo + HUECO + 2, cola.length);

  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(cabecera + cola);
  p7.addCertificate(certificado);
  p7.addSigner({
    key: privateKey,
    certificate: certificado,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
    ],
  });
  p7.sign({ detached: true });
  const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
  const hex = forge.util.bytesToHex(der);
  return {
    pdf: Buffer.from(`${cabecera}<${hex.padEnd(HUECO, '0')}>${cola}`, 'latin1'),
    terminaEnCero: hex.endsWith('00'),
  };
}

describe('verificarFirmaPdf', () => {
  beforeAll(() => {
    const archivo = join(mkdtempSync(join(tmpdir(), 'ac-')), 'ac.pem');
    writeFileSync(archivo, forge.pki.certificateToPem(raiz.cert));
    process.env.FIRMA_CERTIFICADORAS_EXTRA = archivo;
  });

  it('acepta una firma cuyo último byte es cero', () => {
    let firmado = firmar('0');
    for (let i = 1; !firmado.terminaEnCero && i < 4000; i++) firmado = firmar(String(i));

    expect(firmado.terminaEnCero).toBe(true);
    const resultado = verificarFirmaPdf(firmado.pdf);
    expect(resultado.error).toBeUndefined();
    expect(resultado.valido).toBe(true);
  }, 120_000);
});
