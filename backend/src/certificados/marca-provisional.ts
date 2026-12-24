// Copia "PROVISIONAL" de un certificado firmado, para que el cliente lo revise
// antes de la entrega. Se arma en memoria: el archivo firmado no se toca, así
// que sus firmas nunca se dañan. La copia conserva los sellos a la vista, pero
// sin firma digital, para que no pueda usarse como certificado.
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFFont,
  PDFName,
  PDFPage,
  PDFRef,
  PDFStream,
  StandardFonts,
  concatTransformationMatrix,
  degrees,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
  rgb,
} from 'pdf-lib';

export const TEXTO_PROVISIONAL = 'PROVISIONAL – no válido como certificado';

export async function marcarProvisional(pdf: Buffer): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const fuente = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const pagina of doc.getPages()) {
    fijarSellosDeFirma(doc, pagina);
    cruzarTexto(pagina, fuente);
  }
  // Sin formulario no queda ningún campo de firma en la copia.
  doc.catalog.delete(PDFName.of('AcroForm'));
  return doc.save();
}

/** Campo de firma al que pertenece la anotación, si es una. */
function campoDeFirma(anotacion: PDFDict): PDFDict | null {
  if (anotacion.get(PDFName.of('Subtype')) !== PDFName.of('Widget')) return null;
  const campo = anotacion.get(PDFName.of('FT'))
    ? anotacion
    : anotacion.lookupMaybe(PDFName.of('Parent'), PDFDict);
  return campo?.get(PDFName.of('FT')) === PDFName.of('Sig') ? campo : null;
}

/** Pasa el dibujo de cada sello a la página y quita la firma que lo sostenía. */
function fijarSellosDeFirma(doc: PDFDocument, pagina: PDFPage) {
  const anotaciones = pagina.node.Annots();
  if (!anotaciones) return;
  const firmas: number[] = [];
  for (let i = 0; i < anotaciones.size(); i++) {
    const anotacion = anotaciones.lookupMaybe(i, PDFDict);
    const campo = anotacion && campoDeFirma(anotacion);
    if (!campo) continue;
    firmas.push(i);
    dibujarSello(doc, pagina, anotacion!);
    const valor = campo.get(PDFName.of('V'));
    if (valor instanceof PDFRef) doc.context.delete(valor);
  }
  for (const i of firmas.reverse()) {
    const referencia = anotaciones.get(i);
    anotaciones.remove(i);
    if (referencia instanceof PDFRef) doc.context.delete(referencia);
  }
}

function dibujarSello(doc: PDFDocument, pagina: PDFPage, anotacion: PDFDict) {
  const apariencia = anotacion.lookupMaybe(PDFName.of('AP'), PDFDict)?.get(PDFName.of('N'));
  if (!(apariencia instanceof PDFRef)) return;
  const forma = doc.context.lookup(apariencia);
  if (!(forma instanceof PDFStream)) return;
  const hueco = anotacion.lookup(PDFName.of('Rect'), PDFArray).asRectangle();
  const caja = forma.dict.lookup(PDFName.of('BBox'), PDFArray).asRectangle();
  // Una firma invisible no tiene nada que dibujar.
  if (!hueco.width || !hueco.height || !caja.width || !caja.height) return;

  const escalaX = Math.abs(hueco.width / caja.width);
  const escalaY = Math.abs(hueco.height / caja.height);
  const x = Math.min(hueco.x, hueco.x + hueco.width) - caja.x * escalaX;
  const y = Math.min(hueco.y, hueco.y + hueco.height) - caja.y * escalaY;
  const nombre = pagina.node.newXObject('Sello', apariencia);
  pagina.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(escalaX, 0, 0, escalaY, x, y),
    drawObject(nombre),
    popGraphicsState(),
  );
}

/** El texto de lado a lado de la página, en diagonal y semitransparente. */
function cruzarTexto(pagina: PDFPage, fuente: PDFFont) {
  const { x, y, width, height } = pagina.getCropBox();
  // En una página girada 180° el texto saldría de cabeza.
  const invertida = pagina.getRotation().angle % 360 === 180;
  const angulo = Math.atan2(height, width) + (invertida ? Math.PI : 0);
  const tamano =
    (Math.hypot(width, height) * 0.85) / fuente.widthOfTextAtSize(TEXTO_PROVISIONAL, 1);
  const largo = fuente.widthOfTextAtSize(TEXTO_PROVISIONAL, tamano);
  const alto = tamano * 0.7;
  const cos = Math.cos(angulo);
  const sen = Math.sin(angulo);

  pagina.drawText(TEXTO_PROVISIONAL, {
    // Centrado: media longitud hacia atrás en la dirección del texto.
    x: x + width / 2 - (cos * largo) / 2 + (sen * alto) / 2,
    y: y + height / 2 - (sen * largo) / 2 - (cos * alto) / 2,
    size: tamano,
    font: fuente,
    color: rgb(0.8, 0.1, 0.1),
    opacity: 0.35,
    rotate: degrees((angulo * 180) / Math.PI),
  });
}
