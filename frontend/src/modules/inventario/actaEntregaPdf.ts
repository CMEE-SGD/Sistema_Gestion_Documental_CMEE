// Documentos de entrega (una hoja A4) con tres recuadros de firma. Se generan
// en el navegador de quien AUTORIZA, que los revisa y firma; las firmas
// siguientes se agregan sobre ese mismo archivo, sin regenerarlo.
import type { PosicionFirma } from '../../shared/components/organisms/SelectorPosicionFirma';
import { MOTIVO_MOVIMIENTO_LABEL, UNIDAD_LABEL } from './inventarioUtils';
import { Acta, PASOS_ACTA, PersonaActa, RolFirmaActa, nombreCompleto } from './actas';

const ANCHO = 595.28;
const ALTO = 841.89;
const MARGEN = 40;
const SEPARACION = 10;
const ANCHO_RECUADRO = (ANCHO - 2 * MARGEN - 2 * SEPARACION) / 3;
const TOPE_SELLO = 190;
const ALTO_SELLO = 60; // alto disponible para que el QR se pueda escanear

const xRecuadro = (i: number) => MARGEN + i * (ANCHO_RECUADRO + SEPARACION);

/** Lugar del sello visible de cada firma, dentro de su recuadro. */
export const POSICION_SELLO: Record<RolFirmaActa, PosicionFirma> = {
  AUTORIZA: { pagina: 0, x: xRecuadro(0) + 3, y: TOPE_SELLO, ancho: ANCHO_RECUADRO - 6, alto: ALTO_SELLO },
  ENTREGA: { pagina: 0, x: xRecuadro(1) + 3, y: TOPE_SELLO, ancho: ANCHO_RECUADRO - 6, alto: ALTO_SELLO },
  RECIBE: { pagina: 0, x: xRecuadro(2) + 3, y: TOPE_SELLO, ancho: ANCHO_RECUADRO - 6, alto: ALTO_SELLO },
};

export interface DocumentoActa {
  titulo: string;
  codigo: string;
  campos: [string, string][];
  introduccion: string;
  columnas: { titulo: string; ancho: number }[]; // los anchos suman 515
  filas: string[][];
  /** Párrafos bajo la tabla; `destacado` los imprime en negro. */
  notas: { titulo?: string; texto: string; destacado?: boolean }[];
  firmantes: { autoriza: PersonaActa; entrega: PersonaActa; recibe: PersonaActa };
}

export async function generarDocumentoActa(doc: DocumentoActa): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Acta ${doc.codigo}`);
  const pagina = pdf.addPage([ANCHO, ALTO]);
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const negro = rgb(0, 0, 0);
  const gris = rgb(0.35, 0.35, 0.35);

  // Helvetica solo cubre WinAnsi: se reemplaza cualquier otro carácter.
  const limpio = (t: string) => t.replace(/\s+/g, ' ').replace(/[^\x20-\x7E -ÿ–—‘’“”]/g, '?');
  const recortar = (t: string, ancho: number, fuente: typeof normal, tam: number) => {
    let s = limpio(t);
    if (fuente.widthOfTextAtSize(s, tam) <= ancho) return s;
    while (s.length > 1 && fuente.widthOfTextAtSize(`${s}...`, tam) > ancho) s = s.slice(0, -1);
    return `${s}...`;
  };
  const texto = (t: string, x: number, y: number, tam = 10, fuente = normal, ancho = ANCHO - MARGEN - x, color = negro) =>
    pagina.drawText(recortar(t, ancho, fuente, tam), { x, y, size: tam, font: fuente, color });
  const centrado = (t: string, y: number, tam: number, fuente = negrita, x = MARGEN, ancho = ANCHO - 2 * MARGEN) => {
    const s = recortar(t, ancho, fuente, tam);
    pagina.drawText(s, { x: x + (ancho - fuente.widthOfTextAtSize(s, tam)) / 2, y, size: tam, font: fuente, color: negro });
  };
  const linea = (x1: number, y1: number, x2: number, y2: number, grosor = 0.7) =>
    pagina.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: grosor, color: negro });

  /** Parte un texto en líneas que quepan en el ancho útil. */
  const lineas = (t: string, tam: number, ancho = ANCHO - 2 * MARGEN) => {
    const salida: string[] = [];
    let actual = '';
    for (const palabra of limpio(t).split(' ')) {
      const prueba = actual ? `${actual} ${palabra}` : palabra;
      if (normal.widthOfTextAtSize(prueba, tam) <= ancho) actual = prueba;
      else {
        if (actual) salida.push(actual);
        // Una palabra más ancha que la hoja se corta.
        actual = recortar(palabra, ancho, normal, tam);
      }
    }
    if (actual) salida.push(actual);
    return salida;
  };

  centrado('CENTRO DE METROLOGÍA DEL EJÉRCITO', 795, 14);
  centrado(doc.titulo, 777, 11);
  pagina.drawText(limpio(`N.º ${doc.codigo}`), { x: ANCHO - MARGEN - 130, y: 752, size: 11, font: negrita, color: rgb(0.75, 0, 0) });
  linea(MARGEN, 744, ANCHO - MARGEN, 744, 1);

  let y = 724;
  for (const [etiqueta, valor] of doc.campos) {
    texto(etiqueta, MARGEN, y, 10, negrita, 110);
    texto(valor, MARGEN + 110, y, 10);
    y -= 16;
  }
  y -= 8;
  texto(doc.introduccion, MARGEN, y, 10);

  // Tabla
  const altoFila = 18;
  y -= 12;
  const fila = (valores: string[], fuente: typeof normal) => {
    let x = MARGEN;
    doc.columnas.forEach((c, i) => {
      texto(valores[i], x + 4, y - 13, 9, fuente, c.ancho - 8);
      linea(x, y, x, y - altoFila);
      x += c.ancho;
    });
    linea(x, y, x, y - altoFila);
    linea(MARGEN, y - altoFila, x, y - altoFila);
    y -= altoFila;
  };
  linea(MARGEN, y, ANCHO - MARGEN, y);
  fila(doc.columnas.map((c) => c.titulo), negrita);
  doc.filas.forEach((f) => fila(f, normal));

  y -= 20;
  for (const nota of doc.notas) {
    if (nota.titulo) {
      texto(nota.titulo, MARGEN, y, 10, negrita);
      y -= 14;
    }
    for (const l of lineas(nota.texto, 9)) {
      texto(l, MARGEN, y, 9, normal, undefined, nota.destacado ? negro : gris);
      y -= 12;
    }
    y -= 8;
  }

  // Recuadros de firma
  PASOS_ACTA.forEach((paso, i) => {
    const x = xRecuadro(i);
    const persona = doc.firmantes[paso.campo];
    centrado(paso.titulo.toUpperCase(), 202, 10, negrita, x, ANCHO_RECUADRO);
    linea(x + 4, 128, x + ANCHO_RECUADRO - 4, 128);
    centrado(nombreCompleto(persona), 115, 8, normal, x, ANCHO_RECUADRO);
    centrado(`C.I.: ${persona.cedula_identidad ?? '—'}`, 103, 8, normal, x, ANCHO_RECUADRO);
  });

  // Sin "object streams" para que la tabla de referencias sea la clásica que
  // espera la firma incremental.
  return pdf.save({ useObjectStreams: false });
}

/** Acta de salida de insumos y materiales (consumibles). */
export function generarActaPdf(acta: Acta): Promise<Uint8Array> {
  return generarDocumentoActa({
    titulo: 'ACTA DE ENTREGA-RECEPCIÓN DE INSUMOS Y MATERIALES',
    codigo: acta.codigo,
    campos: [
      ['Fecha de emisión:', acta.createdAt.slice(0, 10)],
      ['Motivo:', MOTIVO_MOVIMIENTO_LABEL[acta.motivo] ?? acta.motivo],
      ['Destino:', acta.destino],
    ],
    introduccion: 'Se realiza la entrega-recepción de los siguientes bienes de bodega:',
    columnas: [
      { titulo: 'N.º', ancho: 30 },
      { titulo: 'Código', ancho: 90 },
      { titulo: 'Descripción', ancho: 265 },
      { titulo: 'Cantidad', ancho: 70 },
      { titulo: 'Unidad', ancho: 60 },
    ],
    filas: acta.detalles.map((d, i) => [
      String(i + 1),
      d.producto.codigo,
      d.producto.nombre,
      String(Number(d.cantidad)),
      UNIDAD_LABEL[d.producto.unidad] ?? d.producto.unidad,
    ]),
    notas: [
      {
        texto:
          'Con su firma electrónica, quien autoriza aprueba la salida, quien entrega certifica que entregó los bienes y quien recibe declara haberlos recibido conformes. La existencia se descuenta con la firma de recepción.',
      },
    ],
    firmantes: acta,
  });
}
