// PDF de la PROFORMA (formato AC1.1.F3-2 del CMEE), con el mismo diseño de la
// hoja de cálculo que se usaba: encabezado institucional, datos del cliente,
// tabla de ítems, totales, datos para el pago, notas y espacios de firma.
//
// Se arma en el navegador con pdf-lib (cargado solo al imprimir), a partir de
// los datos ya guardados. Las firmas y el sello se ponen sobre el documento.
import logoUrl from '../../assets/LOGO_CENTRO.png';
import logoEspeUrl from '../../assets/LOGO_ESPE_STORE.png';
import { montoEnLetras } from './montoEnLetras';
import type { PosicionFirma } from '../components/organisms/SelectorPosicionFirma';

export type RolFirmaProforma = 'SERVICIO_CLIENTE' | 'JEFE_SEC';
export type PosicionesFirmaProforma = Record<RolFirmaProforma, PosicionFirma>;

export interface ItemProforma {
  cantidad: number;
  descripcion: string;
  precio_unitario: number;
  marca?: string | null;
  modelo?: string | null;
  rango?: string | null;
  puntos_calibracion?: string | null;
  puntos_por_defecto?: boolean;
}

/** Marca, modelo, rango y puntos de un ítem, en líneas de texto (RF-13). */
export function detalleItem(i: ItemProforma): string[] {
  const equipo = [
    i.marca && `Marca: ${i.marca}`,
    i.modelo && `Modelo: ${i.modelo}`,
    i.rango && `Rango: ${i.rango}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const puntos = i.puntos_por_defecto ? 'por defecto' : i.puntos_calibracion;
  return [equipo, puntos ? `Puntos de calibración: ${puntos}` : ''].filter(Boolean);
}

export interface ProformaPdfDatos {
  numero: string;
  fecha_emision: string; // YYYY-MM-DD
  cliente: string;
  representante: string;
  direccion: string;
  ruc: string;
  telefono: string;
  fax: string;
  email: string;
  items: ItemProforma[];
  subtotal: number;
  iva_porcentaje: number;
  iva: number;
  total: number;
  observaciones: string;
  firma_servicio_cliente: string;
  firma_jefe_sec: string;
}

const DATOS_PAGO = [
  'ENTIDAD SECTOR PÚBLICO: NO RETENER IMPUESTO A LA RENTA NI IVA',
  'PARA DEPÓSITO: BANCO PICHINCHA',
  'CUENTA CORRIENTE N.º 2100338793    CÓDIGO SUBLÍNEA:',
  'FAVOR EMITIR EL CHEQUE A NOMBRE DE: ESPE-STORE',
];

const NOTAS = [
  'Los equipos deben ser entregados en las instalaciones del CMEE, si la calibración es en laboratorio.',
  'Tiempo requerido para la calibración: 8 días laborables, y 15 días para equipos especiales, a partir del ingreso en el laboratorio designado de acuerdo al turno establecido.',
  'El precio de la proforma no incluye el costo de fusibles y/u otros repuestos.',
  'Los equipos se recibirán limpios y libres de residuos grasos.',
  'Esta proforma es válida por 15 días y está sujeta a cambios imprevistos.',
  'Para la calibración en SITU, la transportación se coordinará con el cliente.',
  'Una vez finalizada la calibración y comunicado al cliente, pasados los 60 días el CMEE no se responsabiliza sobre el equipo y procederá a cancelar bodegaje.',
  'Los equipos calibrados se retirarán contra entrega del valor cancelado. EL CLIENTE SOLICITARÁ LA FACTURA.',
];

const FILAS_MINIMAS = 12;

/** Los escudos originales pesan demasiado: se reducen antes de incrustarlos. */
async function imagenLigera(url: string, anchoMax: number): Promise<ArrayBuffer> {
  const original = await fetch(url).then((r) => r.arrayBuffer());
  if (typeof document === 'undefined') return original;
  try {
    const bmp = await createImageBitmap(new Blob([original]));
    const escala = Math.min(1, anchoMax / bmp.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * escala);
    canvas.height = Math.round(bmp.height * escala);
    const ctx = canvas.getContext('2d');
    if (!ctx) return original;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    return blob ? await blob.arrayBuffer() : original;
  } catch {
    return original;
  }
}

/** 600 → "600,0000" (cuatro decimales, como en la hoja). */
const cifra = (n: number) =>
  n.toLocaleString('es-EC', { minimumFractionDigits: 4, maximumFractionDigits: 4 });

export async function generarProformaPdf(
  datos: ProformaPdfDatos,
  /** Recibe dónde va el sello de cada firma electrónica. */
  alUbicarFirmas?: (posiciones: PosicionesFirmaProforma) => void,
): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');

  const pdf = await PDFDocument.create();
  pdf.setTitle(`Proforma ${datos.numero}`);
  pdf.setProducer('SGD-CMEE');
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  type Fuente = typeof normal;

  const logo = await pdf.embedPng(await imagenLigera(logoUrl, 420));
  const logoEspe = await pdf.embedPng(await imagenLigera(logoEspeUrl, 540));

  const NEGRO = rgb(0.08, 0.08, 0.08);
  const AZUL_CLARO = rgb(0.86, 0.9, 0.95);
  const VERDE = rgb(0.61, 0.73, 0.35);
  const VERDE_CLARO = rgb(0.92, 0.94, 0.87);

  const W = 595.28;
  const H = 841.89;
  const MI = 30;
  const MD = W - 30;
  const ANCHO = MD - MI;
  const FONDO = H - 30; // límite inferior (medido desde arriba)

  // Solo caracteres que la fuente estándar (WinAnsi) puede dibujar.
  const seguro = (t: string, f: Fuente) => {
    let r = '';
    for (const ch of t.replace(/\s+/g, ' ')) {
      try {
        f.encodeText(ch);
        r += ch;
      } catch {
        r += '?';
      }
    }
    return r;
  };

  /** Divide un texto en líneas que quepan en `max`, partiendo palabras muy largas. */
  const envolver = (t: string, f: Fuente, s: number, max: number): string[] => {
    const lineas: string[] = [];
    for (const parrafo of (t ?? '').split(/\r?\n/)) {
      let actual = '';
      for (let p of seguro(parrafo, f).split(' ')) {
        const prueba = actual ? `${actual} ${p}` : p;
        if (f.widthOfTextAtSize(prueba, s) <= max) {
          actual = prueba;
          continue;
        }
        if (actual) lineas.push(actual);
        while (f.widthOfTextAtSize(p, s) > max && p.length > 1) {
          let corte = p.length - 1;
          while (corte > 1 && f.widthOfTextAtSize(p.slice(0, corte), s) > max) corte--;
          lineas.push(p.slice(0, corte));
          p = p.slice(corte);
        }
        actual = p;
      }
      if (actual) lineas.push(actual);
    }
    return lineas;
  };

  let page = pdf.addPage([W, H]);
  let y = 30; // posición vertical actual, medida desde arriba

  const texto = (
    t: string,
    x: number,
    yTop: number,
    opt: { f?: Fuente; s?: number; max?: number; centro?: [number, number]; derecha?: number } = {},
  ) => {
    const f = opt.f ?? normal;
    let s = opt.s ?? 8;
    let st = seguro(t ?? '', f);
    if (opt.max) {
      while (s > 6 && f.widthOfTextAtSize(st, s) > opt.max) s -= 0.25;
      while (st.length > 1 && f.widthOfTextAtSize(st, s) > opt.max) st = st.slice(0, -1);
    }
    let px = x;
    if (opt.centro) px = (opt.centro[0] + opt.centro[1] - f.widthOfTextAtSize(st, s)) / 2;
    if (opt.derecha != null) px = opt.derecha - f.widthOfTextAtSize(st, s);
    page.drawText(st, { x: px, y: H - yTop, size: s, font: f, color: NEGRO });
  };

  const caja = (x: number, yTop: number, w: number, h: number, relleno?: ReturnType<typeof rgb>) =>
    page.drawRectangle({
      x,
      y: H - yTop - h,
      width: w,
      height: h,
      borderColor: NEGRO,
      borderWidth: 0.7,
      color: relleno,
    });

  const nuevaHoja = () => {
    page = pdf.addPage([W, H]);
    y = 30;
  };

  /** Pasa a otra hoja si el bloque que sigue no cabe en la actual. */
  const reservar = (alto: number) => {
    if (y + alto > FONDO) nuevaHoja();
  };

  // ---- encabezado ----
  caja(MI, y, ANCHO, 72, AZUL_CLARO);
  page.drawImage(logo, { x: MI + 8, y: H - y - 68, width: 64, height: 64 });
  const altoEspe = (96 * logoEspe.height) / logoEspe.width;
  page.drawImage(logoEspe, { x: MD - 102, y: H - y - 12 - altoEspe, width: 96, height: altoEspe });
  const centro: [number, number] = [MI + 80, MD - 108];
  texto('RUC: 1793211474001', 0, y + 11, { centro });
  texto('CENTRO DE METROLOGÍA DEL EJÉRCITO ECUATORIANO', 0, y + 28, { f: negrita, s: 11, centro });
  texto('EN CONVENIO CON ESPE-STORE', 0, y + 43, { f: negrita, s: 9, centro });
  texto('SERVICIOS DE CALIBRACIÓN Y/O CARACTERIZACIÓN', 0, y + 55, { f: negrita, s: 7.5, centro });
  texto('Web: www.cmee.mil.ec   e-mail: dpa_cmee@cmee.mil.ec / dpa_cmee@hotmail.com', 0, y + 68, {
    f: negrita,
    s: 7,
    centro,
    max: centro[1] - centro[0],
  });
  y += 77;

  // ---- título y número ----
  const xNum = MD - 150;
  caja(MI, y, ANCHO - 150, 36, VERDE);
  texto('PROFORMA', 0, y + 26, { f: negrita, s: 22, centro: [MI, xNum] });
  caja(xNum, y, 150, 18, VERDE);
  texto(`No. ${datos.numero}`, 0, y + 12, { f: negrita, s: 8.5, centro: [xNum, MD], max: 142 });
  caja(xNum, y + 18, 150, 18, VERDE);
  texto('AC1.1.F3-2', 0, y + 30, { centro: [xNum, MD] });
  y += 42;

  // ---- datos del cliente ----
  const [a, m, d] = datos.fecha_emision.slice(0, 10).split('-');
  const izquierda: [string, string][] = [
    ['Cliente:', datos.cliente],
    ['Representante:', datos.representante],
    ['Dirección:', datos.direccion],
    ['RUC:', datos.ruc],
  ];
  const derecha: [string, string][] = [
    ['Teléfono:', datos.telefono],
    ['Fecha:', `${Number(d)}/${Number(m)}/${a}`],
    ['Fax:', datos.fax],
    ['e-mail:', datos.email],
  ];
  const xDer = MI + 320;
  izquierda.forEach(([etiqueta, valor], i) => {
    const yf = y + i * 14;
    caja(MI, yf, 72, 14, AZUL_CLARO);
    caja(MI + 72, yf, 240, 14);
    texto(etiqueta, MI + 3, yf + 10, { f: negrita, s: 7.5 });
    texto(valor, MI + 76, yf + 10, { s: 8, max: 232 });
    const [et2, val2] = derecha[i];
    caja(xDer, yf, 58, 14, AZUL_CLARO);
    caja(xDer + 58, yf, MD - xDer - 58, 14);
    texto(et2, xDer + 3, yf + 10, { f: negrita, s: 7.5 });
    texto(val2, xDer + 62, yf + 10, { s: 8, max: MD - xDer - 66 });
  });
  y += 4 * 14 + 14;

  envolver(
    'En atención a su amable solicitud, me complazco en presentar nuestra propuesta económica para brindar los servicios de calibración y/o caracterización del (los) siguiente(s) equipo(s):',
    normal,
    8,
    ANCHO,
  ).forEach((l) => {
    texto(l, MI, y);
    y += 10;
  });
  y += 4;

  // ---- tabla de ítems ----
  const cols = [32, 32, ANCHO - 32 - 32 - 72 - 76, 72, 76];
  const xs = cols.reduce<number[]>((acc, w) => [...acc, acc[acc.length - 1] + w], [MI]);

  const celdas = (alto: number, relleno?: ReturnType<typeof rgb>) =>
    cols.forEach((w, i) => caja(xs[i], y, w, alto, relleno));

  const encabezadoTabla = () => {
    celdas(24, VERDE_CLARO);
    const titulos = [['Item'], ['Cant.'], ['Descripción del equipo y trabajo'], ['V. Unitario', 'Dólares'], ['Valor Total', 'Dólares']];
    titulos.forEach((lineas, i) =>
      lineas.forEach((t, j) =>
        texto(t, 0, y + (lineas.length === 1 ? 15 : 10 + j * 10), {
          f: negrita,
          s: 7.5,
          centro: [xs[i], xs[i + 1]],
        }),
      ),
    );
    y += 24;
  };
  encabezadoTabla();

  const filas = Math.max(FILAS_MINIMAS, datos.items.length);
  for (let i = 0; i < filas; i++) {
    const item = datos.items[i];
    const lineas = item
      ? envolver([item.descripcion, ...detalleItem(item)].join('\n'), normal, 8, cols[2] - 8)
      : [];
    // Una descripción más alta que la hoja se reparte en varias filas.
    let desde = 0;
    // El ítem pasa entero a la hoja siguiente si allí sí cabe completo.
    const altoTotal = lineas.length * 10 + 3;
    if (y + altoTotal > FONDO && altoTotal <= FONDO - 54) {
      nuevaHoja();
      encabezadoTabla();
    }
    do {
      if (y + 13 > FONDO) {
        nuevaHoja();
        encabezadoTabla();
      }
      const caben = Math.max(1, Math.floor((FONDO - y - 4) / 10));
      const parte = lineas.slice(desde, desde + caben);
      const alto = Math.max(13, parte.length * 10 + 3);
      celdas(alto);
      if (desde === 0) {
        texto(String(i + 1).padStart(2, '0'), 0, y + 10, { centro: [xs[0], xs[1]] });
        if (item) {
          texto(String(item.cantidad), 0, y + 10, { centro: [xs[1], xs[2]] });
          texto(cifra(item.precio_unitario), 0, y + 10, { derecha: xs[4] - 4 });
          texto(cifra(item.cantidad * item.precio_unitario), 0, y + 10, { derecha: xs[5] - 4 });
        }
      }
      parte.forEach((l, j) => texto(l, xs[2] + 4, y + 10 + j * 10));
      y += alto;
      desde += caben;
    } while (desde < lineas.length);
  }

  // ---- totales ----
  reservar(3 * 14 + 22);
  const totales: [string, number][] = [
    ['SUBTOTAL', datos.subtotal],
    [`IVA ${datos.iva_porcentaje}%`, datos.iva],
    ['TOTAL', datos.total],
  ];
  totales.forEach(([etiqueta, valor]) => {
    caja(xs[3], y, cols[3], 14);
    caja(xs[4], y, cols[4], 14);
    texto(etiqueta, xs[3] + 4, y + 10, { f: negrita });
    texto(cifra(valor), 0, y + 10, { derecha: MD - 4 });
    y += 14;
  });
  y += 14;
  envolver(`SON: ${montoEnLetras(datos.total)}`, negrita, 8.5, ANCHO).forEach((l) => {
    texto(l, MI, y, { f: negrita, s: 8.5 });
    y += 11;
  });

  // ---- observaciones técnicas y datos para el pago ----
  const anchoBloque = 400;
  const xBloque = MI + 66;
  const lineasObs = envolver(datos.observaciones, normal, 7.5, anchoBloque - 10);
  // Las observaciones largas siguen en otra hoja en vez de salirse de la página.
  let pendientes = lineasObs;
  while (pendientes.length > 0) {
    reservar(20);
    const caben = Math.max(1, Math.floor((FONDO - y - 6) / 10));
    const parte = pendientes.slice(0, caben);
    caja(xBloque, y, anchoBloque, parte.length * 10 + 6);
    parte.forEach((l, i) => texto(l, xBloque + 5, y + 10 + i * 10, { s: 7.5 }));
    y += parte.length * 10 + 6;
    pendientes = pendientes.slice(caben);
  }
  reservar(DATOS_PAGO.length * 11 + 6);
  caja(xBloque, y, anchoBloque, DATOS_PAGO.length * 11 + 6);
  DATOS_PAGO.forEach((l, i) =>
    texto(l, xBloque + 5, y + 11 + i * 11, { f: negrita, s: 7.5, max: anchoBloque - 10 }),
  );
  y += DATOS_PAGO.length * 11 + 14;

  // ---- notas ----
  const lineasNotas = NOTAS.flatMap((n) => envolver(`* ${n}`, normal, 7, ANCHO - 8));
  reservar(14 + lineasNotas.length * 9 + 6);
  caja(MI, y, ANCHO, 14, VERDE_CLARO);
  texto('NOTAS:', MI + 4, y + 10, { f: negrita, s: 8.5 });
  y += 14;
  caja(MI, y, ANCHO, lineasNotas.length * 9 + 6);
  lineasNotas.forEach((l, i) => texto(l, MI + 4, y + 10 + i * 9, { s: 7 }));
  y += lineasNotas.length * 9 + 6;

  // ---- firmas ----
  reservar(120);
  const firma = (titulo: string, nombre: string, x: number) => {
    texto(titulo, 0, y + 14, { centro: [x, x + 180] });
    page.drawLine({
      start: { x: x + 20, y: H - y - 74 },
      end: { x: x + 160, y: H - y - 74 },
      thickness: 0.6,
      color: NEGRO,
    });
    texto(nombre, 0, y + 84, { centro: [x, x + 180], max: 180 });
    texto('SGOP. DE COM', 0, y + 94, { f: negrita, centro: [x, x + 180] });
  };
  firma('SERVICIO AL CLIENTE', datos.firma_servicio_cliente, MI + 30);
  firma('JEFE DEL SEC Y REM', datos.firma_jefe_sec, MD - 210);
  // El sello ocupa el hueco entre el título y la línea de cada firma.
  const sello = (x: number): PosicionFirma => ({
    pagina: pdf.getPageCount() - 1,
    x: x + 10,
    y: H - y - 18,
    ancho: 160,
    alto: 54,
  });
  alUbicarFirmas?.({ SERVICIO_CLIENTE: sello(MI + 30), JEFE_SEC: sello(MD - 210) });
  y += 108;

  texto('Dirección: Av. Los Pinos y Manuel Cabeza de Vaca    Tlf. 2414-432    Fax: 3285-202', 0, y, {
    centro: [MI, MD],
  });
  texto('QUITO - ECUADOR', 0, y + 10, { f: negrita, centro: [MI, MD] });

  return pdf.save();
}
