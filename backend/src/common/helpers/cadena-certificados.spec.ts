import * as forge from 'node-forge';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

interface Emitido {
  cert: forge.pki.Certificate;
  clave: forge.pki.rsa.PrivateKey;
  der: Buffer;
}

function crear(nombre: string, esCa: boolean, emisor?: Emitido): Emitido {
  const par = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = par.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  cert.setSubject([{ name: 'commonName', value: nombre }]);
  cert.setIssuer((emisor?.cert ?? cert).subject.attributes);
  cert.setExtensions([{ name: 'basicConstraints', cA: esCa }]);
  cert.sign(emisor?.clave ?? par.privateKey, forge.md.sha256.create());
  const der = Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes(), 'binary');
  return { cert, clave: par.privateKey, der };
}

describe('emitidoPorCertificadora', () => {
  const raiz = crear('Raíz de prueba', true);
  const intermedia = crear('Intermedia de prueba', true, raiz);
  let emitido: typeof import('./cadena-certificados').emitidoPorCertificadora;

  beforeAll(async () => {
    const archivo = join(mkdtempSync(join(tmpdir(), 'ac-')), 'ac.pem');
    writeFileSync(archivo, forge.pki.certificateToPem(raiz.cert));
    process.env.FIRMA_CERTIFICADORAS_EXTRA = archivo;
    emitido = (await import('./cadena-certificados')).emitidoPorCertificadora;
  });

  it('acepta un certificado emitido por una certificadora', () => {
    expect(emitido(crear('Ana', false, raiz).der, [])).toBe(true);
  });

  it('acepta la cadena con un intermedio incluido en la firma', () => {
    expect(emitido(crear('Ana', false, intermedia).der, [intermedia.der])).toBe(true);
  });

  it('rechaza un certificado autofirmado', () => {
    const solo = crear('Ana', false);
    expect(emitido(solo.der, [solo.der])).toBe(false);
  });

  it('rechaza una raíz propia incluida en la firma', () => {
    const propia = crear('Raíz de prueba', true); // mismo nombre, otra clave
    expect(emitido(crear('Ana', false, propia).der, [propia.der])).toBe(false);
  });

  it('rechaza un certificado emitido por el de una persona', () => {
    const persona = crear('Ana', false, raiz);
    expect(emitido(crear('Otra', false, persona).der, [persona.der])).toBe(false);
  });
});
