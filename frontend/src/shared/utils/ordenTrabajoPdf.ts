// PDF de la ORDEN DE TRABAJO (formato AC1.2.F1-3 del CMEE), con el diseño de
// la plantilla de impresión que el centro usaba en Excel: encabezado
// institucional, número en rojo, datos del cliente, tabla de equipos,
// requerimiento de calibración (general o específico), observaciones,
// almacenamiento / proforma / tiempo de entrega / forma de ingreso, las
// condiciones de trabajo y los recuadros de firma.
//
// Se arma en el navegador con pdf-lib (que se carga solo al imprimir), a partir
// de los datos ya guardados de la orden. Mismo estilo que la nota de entrega.
import logoUrl from '../../assets/LOGO_CENTRO.png';
import type { PosicionFirma } from '../components/organisms/SelectorPosicionFirma';

export interface OrdenTrabajoEquipoPdf {
  equipo: string;
  marca?: string;
  modelo?: string;
  serie?: string;
  codigo_cmee?: string;
  laboratorio?: string;
  accesorios?: string;
  tipo_requerimiento?: string; // 'GENERAL' | 'ESPECIFICO' | ''
  requerimiento?: string;
}

export interface OrdenTrabajoPdfDatos {
  numero: string;
  fecha_ingreso: string; // YYYY-MM-DD
  cliente: string;
  representante: string;
  ruc: string;
  direccion: string;
  email: string;
  telefono: string;
  equipos: OrdenTrabajoEquipoPdf[];
  observaciones?: string;
  proforma?: string;
  tiempo_entrega?: string;
  forma_ingreso?: string; // 'DIRECTO' | 'COURIER' | ''
  ingreso_empresa?: string;
  ingreso_guia?: string;
  cliente_firma_nombre?: string;
  cliente_firma_ci?: string;
  cmee_firma_nombre?: string;
  cmee_firma_ci?: string;
}

// Condiciones de trabajo, tal como constan en la plantilla del formato AC1.2.F1-3.
const CONDICIONES = [
  '1.- La presente ORDEN DE TRABAJO, no justifica el correcto funcionamiento de el (los) equipo(s), para ser calibrado(s) EL CMEE de ser necesario notificará al Cliente las novedades existentes dentro de las 48 horas subsiguientes al ingreso de el (los) equipo(s) al Laboratorio de Calibración respectivo.',
  '2.- El Cliente se responsabiliza de informar de la aplicación y condiciones de uso del equipo, proporcionar manuales y software de ser necesario para el proceso de calibración.',
  '3.- El (los) equipo(s) que usted entrega para calibrar serán sometidos a la aplicación del procedimiento técnico establecido por el CMEE para el diagnóstico, evaluación y calibración, de suscitarse daños por desconocer funciones adicionales a las solicitada(s) para la calibración, a falta de información del cliente o de los manuales técnicos que acompañen al equipo, el CMEE no se responsabiliza por los daños ocasionados en estos casos exclusivamente.',
  '4.- El presente registro contempla exclusivamente el ingreso del equipo para calibración.',
  '5.- Para ser retirado el equipo, los valores facturados deben ser cancelados en su totalidad a nombre, de la razón social que consta en la factura.',
  '6.- El CMEE, no se responsabiliza si el equipo no es retirado dentro de 60 días a partir de que se comunique al cliente o representante de su calibración.',
  '7.- De no existir PROFORMA previa, el cliente acepta los precios establecidos por el C.M.E.E.',
  '8.- ACUERDO DE CONFIDENCIALIDAD: el laboratorio es responsable de la gestión de toda la información confidencial obtenida o creada durante la realización de las actividades de laboratorio, y no hará pública dicha información a menos que sea requerido por la ley, o autorizado por disposiciones contractuales.',
];

const FILAS_POR_HOJA = 10;

/** El escudo original pesa más de 1 MB: se reduce antes de incrustarlo en el PDF. */
async function logoLigero(): Promise<ArrayBuffer> {
  const original = await fetch(logoUrl).then((r) => r.arrayBuffer());
  if (typeof document === 'undefined') return original;
  try {
    const bmp = await createImageBitmap(new Blob([original]));
    const lado = 420;
    const canvas = document.createElement('canvas');
    canvas.width = lado;
    canvas.height = lado;
    const ctx = canvas.getContext('2d');
    if (!ctx) return original;
    ctx.drawImage(bmp, 0, 0, lado, lado);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    return blob ? await blob.arrayBuffer() : original;
  } catch {
    return original;
  }
}

/** Las fechas del sistema van en orden año-mes-día ("2026-12-22"). */
function fechaHoja(iso?: string): string {
  if (!iso) return '';
  const [a, m, d] = iso.slice(0, 10).split('-');
  if (!a || !m || !d) return iso;
  return `${a}-${m}-${d}`;
}

// ---------------------------------------------------------------------------
// Datos de una orden del sistema → datos del PDF
// ---------------------------------------------------------------------------

interface OrdenParaPdf {
  orden_trabajo_fisica: string;
  fecha_ingreso: string;
  n_proforma?: string | null;
  observaciones?: string | null;
  forma_ingreso?: string | null;
  ingreso_empresa?: string | null;
  ingreso_guia?: string | null;
  tiempo_entrega_estimado?: string | null;
  firma_cliente_nombre?: string | null;
  firma_cliente_ci?: string | null;
  firma_cmee_nombre?: string | null;
  firma_cmee_ci?: string | null;
  cliente?: {
    nombre?: string | null;
    representante?: string | null;
    ruc?: string | null;
    direccion?: string | null;
    email?: string | null;
    telefono?: string | null;
  } | null;
  recibe_responsable?: { nombre?: string | null; apellidos?: string | null; cedula_identidad?: string | null } | null;
  equipos: {
    equipo_descripcion: string;
    marca?: string | null;
    modelo?: string | null;
    codigo_serie?: string | null;
    codigo_cmee?: string | null;
    accesorios?: string | null;
    requerimientos_calibracion?: string | null;
    tipo_requerimiento?: string | null;
    laboratorio?: { nombre?: string | null } | null;
  }[];
}

/**
 * Arma los datos del PDF desde la orden guardada. Si no se escribió quién
 * recibe en el CMEE, se usa la persona que registró la orden (receptor).
 */
export function datosOrdenTrabajoPdf(orden: OrdenParaPdf): OrdenTrabajoPdfDatos {
  const c = orden.cliente ?? {};
  const receptor = orden.recibe_responsable;
  const nombreReceptor = receptor ? `${receptor.nombre ?? ''} ${receptor.apellidos ?? ''}`.trim() : '';
  return {
    numero: orden.orden_trabajo_fisica,
    fecha_ingreso: orden.fecha_ingreso,
    cliente: c.nombre ?? '',
    representante: c.representante ?? '',
    ruc: c.ruc ?? '',
    direccion: c.direccion ?? '',
    email: c.email ?? '',
    telefono: c.telefono ?? '',
    equipos: orden.equipos.map((e) => ({
      equipo: e.equipo_descripcion,
      marca: e.marca ?? '',
      modelo: e.modelo ?? '',
      // Serie del fabricante y código CMEE son datos distintos: van en columnas separadas.
      serie: e.codigo_serie ?? '',
      codigo_cmee: e.codigo_cmee ?? '',
      laboratorio: (e.laboratorio?.nombre ?? '').replace(/^Laboratorio\s+/i, 'Lab. '),
      accesorios: e.accesorios ?? '',
      tipo_requerimiento: e.tipo_requerimiento ?? '',
      requerimiento: e.requerimientos_calibracion ?? '',
    })),
    observaciones: orden.observaciones ?? '',
    proforma: orden.n_proforma ?? '',
    tiempo_entrega: orden.tiempo_entrega_estimado ?? '',
    forma_ingreso: orden.forma_ingreso ?? '',
    ingreso_empresa: orden.ingreso_empresa ?? '',
    ingreso_guia: orden.ingreso_guia ?? '',
    cliente_firma_nombre: orden.firma_cliente_nombre ?? '',
    cliente_firma_ci: orden.firma_cliente_ci ?? '',
    cmee_firma_nombre: orden.firma_cmee_nombre || nombreReceptor,
    cmee_firma_ci: orden.firma_cmee_ci || (orden.firma_cmee_nombre ? '' : receptor?.cedula_identidad ?? ''),
  };
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

export async function generarOrdenTrabajoPdf(
  datos: OrdenTrabajoPdfDatos,
  /** Recibe dónde va el sello de cada firma electrónica (en la última hoja). */
  alUbicarFirmas?: (posiciones: Record<'CMEE' | 'CLIENTE', PosicionFirma>) => void,
): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');

  const pdf = await PDFDocument.create();
  pdf.setTitle(`Orden de trabajo ${datos.numero}`);
  pdf.setProducer('SGD-CMEE');
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const cursiva = await pdf.embedFont(StandardFonts.HelveticaBoldOblique);
  const logo = await pdf.embedPng(await logoLigero());

  const NEGRO = rgb(0.1, 0.1, 0.1);
  const OSCURO = rgb(0.27, 0.27, 0.27);
  const GRIS = rgb(0.55, 0.55, 0.55);
  const LINEA = rgb(0.45, 0.45, 0.45);
  const ROJO = rgb(0.7, 0.12, 0.1);
  const BLANCO = rgb(1, 1, 1);

  const W = 595.28;
  const H = 841.89;
  const MI = 30;
  const MD = W - 30;
  const ANCHO = MD - MI;

  const seguro = (t: string, f: typeof normal) => {
    let r = '';
    for (const ch of (t ?? '').replace(/\s+/g, ' ')) {
      try {
        f.encodeText(ch);
        r += ch;
      } catch {
        r += '?';
      }
    }
    return r;
  };
  const ancho = (t: string, f: typeof normal, s: number) => f.widthOfTextAtSize(t, s);
  const ajustar = (t: string, f: typeof normal, s: number, max: number) => {
    let txt = seguro(t, f);
    let size = s;
    while (size > 5.5 && ancho(txt, f, size) > max) size -= 0.25;
    if (ancho(txt, f, size) > max) {
      while (txt.length > 1 && ancho(txt + '…', f, size) > max) txt = txt.slice(0, -1);
      txt += '…';
    }
    return { txt, size };
  };
  const envolver = (t: string, f: typeof normal, s: number, max: number): string[] => {
    const palabras = seguro(t, f).split(' ');
    const lineas: string[] = [];
    let actual = '';
    for (const p of palabras) {
      const prueba = actual ? `${actual} ${p}` : p;
      if (ancho(prueba, f, s) <= max) actual = prueba;
      else {
        if (actual) lineas.push(actual);
        actual = p;
      }
    }
    if (actual) lineas.push(actual);
    return lineas;
  };

  const hojas = Math.max(1, Math.ceil(datos.equipos.length / FILAS_POR_HOJA));

  for (let h = 0; h < hojas; h++) {
    const page = pdf.addPage([W, H]);
    const Y = (yTop: number) => H - yTop;
    type Opt = { f?: typeof normal; s?: number; color?: ReturnType<typeof rgb>; centroEn?: [number, number]; derechaEn?: number };
    const texto = (t: string, x: number, yTop: number, opt: Opt = {}) => {
      const f = opt.f ?? normal;
      const s = opt.s ?? 8;
      const st = seguro(t, f);
      let px = x;
      if (opt.centroEn) px = opt.centroEn[0] + (opt.centroEn[1] - opt.centroEn[0] - ancho(st, f, s)) / 2;
      if (opt.derechaEn != null) px = opt.derechaEn - ancho(st, f, s);
      page.drawText(st, { x: px, y: Y(yTop), size: s, font: f, color: opt.color ?? NEGRO });
    };
    const linea = (x1: number, y1: number, x2: number, y2: number, grosor = 0.5, color = LINEA) =>
      page.drawLine({ start: { x: x1, y: Y(y1) }, end: { x: x2, y: Y(y2) }, thickness: grosor, color });
    const rect = (
      x: number,
      yTop: number,
      w: number,
      hh: number,
      r: number,
      opt: { borde?: ReturnType<typeof rgb>; grosor?: number; relleno?: ReturnType<typeof rgb> } = {},
    ) => {
      const path = `M ${r} 0 L ${w - r} 0 Q ${w} 0 ${w} ${r} L ${w} ${hh - r} Q ${w} ${hh} ${w - r} ${hh} ` +
        `L ${r} ${hh} Q 0 ${hh} 0 ${hh - r} L 0 ${r} Q 0 0 ${r} 0 Z`;
      page.drawSvgPath(path, { x, y: Y(yTop), borderColor: opt.borde, borderWidth: opt.borde ? opt.grosor ?? 0.8 : 0, color: opt.relleno });
    };
    /** Casilla con una X si está marcada. */
    const casilla = (x: number, yTop: number, marcada: boolean) => {
      page.drawRectangle({ x, y: Y(yTop + 8.5), width: 8.5, height: 8.5, borderColor: LINEA, borderWidth: 0.6 });
      if (marcada) {
        linea(x + 1.5, yTop + 1.5, x + 7, yTop + 7, 1.1, NEGRO);
        linea(x + 7, yTop + 1.5, x + 1.5, yTop + 7, 1.1, NEGRO);
      }
    };

    // ---- marca de agua ----
    const wm = 330;
    page.drawImage(logo, { x: (W - wm) / 2, y: Y(445 + wm / 2), width: wm, height: wm, opacity: 0.07 });

    // ---- encabezado ----
    page.drawImage(logo, { x: MI, y: Y(30 + 64), width: 64, height: 64 });
    const cx: [number, number] = [100, 372];
    texto('CENTRO DE METROLOGÍA DEL EJÉRCITO ECUATORIANO', 0, 44, { f: negrita, s: 10.5, centroEn: cx });
    texto('“CMEE”', 0, 58, { f: negrita, s: 12, centroEn: cx });
    texto('DIRECCIÓN: FUERTE MILITAR “RUMIÑAHUI”', 0, 69, { f: negrita, s: 6.3, centroEn: cx });
    texto('Av. de los Pinos E7-105 y Manuel Cabeza de Vaca / Urb. Kennedy', 0, 77, { s: 6, centroEn: cx });
    texto('Teléfono: (593-2) 3285 202', 0, 85, { s: 6, centroEn: cx });
    texto('e-mail: dpa_cmee@cmee.mil.ec / WEB SITE: www.cmee.mil.ec', 0, 93, { s: 6, centroEn: cx });
    texto('Quito - Ecuador', 0, 101, { f: negrita, s: 6, centroEn: cx });

    texto('AC1.2.F1-3', 0, 40, { f: negrita, s: 8.5, derechaEn: MD });
    rect(378, 48, MD - 378, 27, 4, { relleno: OSCURO });
    texto('ORDEN DE TRABAJO', 0, 67, { f: negrita, s: 13, color: BLANCO, centroEn: [378, MD] });
    const num = ajustar(datos.numero, negrita, 15, MD - 378 - 10);
    texto(num.txt, 0, 96, { f: negrita, s: num.size, color: ROJO, centroEn: [378, MD] });

    // ---- datos del cliente ----
    linea(MI, 112, MD, 112, 0.7, OSCURO);
    texto('REGISTRO DE INGRESO', 0, 123, { f: negrita, s: 8.5, centroEn: [MI, MD] });
    linea(MI, 128, MD, 128, 0.7, OSCURO);
    const campo = (etiqueta: string, valor: string, x: number, yTop: number, xFin: number) => {
      texto(etiqueta, x, yTop, { f: cursiva, s: 7.5 });
      const xi = x + ancho(seguro(etiqueta, cursiva), cursiva, 7.5) + 4;
      linea(xi, yTop + 2, xFin, yTop + 2, 0.5, GRIS);
      const v = ajustar(valor, normal, 9, xFin - xi - 4);
      texto(v.txt, xi + 3, yTop, { s: v.size });
    };
    campo('Fecha de Ingreso:', fechaHoja(datos.fecha_ingreso), MI + 4, 145, 280);
    campo('RUC:', datos.ruc, 292, 145, MD - 4);
    campo('Cliente:', datos.cliente, MI + 4, 161, MD - 4);
    campo('Representante:', datos.representante, MI + 4, 177, 360);
    campo('Teléfono:', datos.telefono, 370, 177, MD - 4);
    campo('Dirección:', datos.direccion, MI + 4, 193, 330);
    campo('Email:', datos.email, 340, 193, MD - 4);

    // ---- tabla de equipos ----
    const filas = datos.equipos.slice(h * FILAS_POR_HOJA, (h + 1) * FILAS_POR_HOJA);
    const altoHead = 13;
    const altoFila = 12.6;
    const altoCuerpo = altoFila * FILAS_POR_HOJA;
    const colsEq = [16, 92, 58, 58, 66, 74, 60, ANCHO - 16 - 92 - 58 - 58 - 66 - 74 - 60];
    const encEq = ['ORD', 'EQUIPO', 'MARCA', 'MODELO', 'SERIE', 'CÓDIGO CMEE', 'LAB', 'ACCESORIOS'];
    const yTabla = 204;
    rect(MI, yTabla, ANCHO, altoHead + altoCuerpo, 5, { borde: OSCURO, grosor: 1 });
    rect(MI, yTabla, ANCHO, altoHead, 5, { relleno: OSCURO });
    let xc = MI;
    colsEq.forEach((w, i) => {
      texto(encEq[i], 0, yTabla + 9, { f: negrita, s: i === 0 ? 5.6 : 6.8, color: BLANCO, centroEn: [xc, xc + w] });
      if (i > 0) linea(xc, yTabla + altoHead, xc, yTabla + altoHead + altoCuerpo, 0.4);
      xc += w;
    });
    for (let i = 0; i < FILAS_POR_HOJA; i++) {
      const yf = yTabla + altoHead + altoFila * i;
      if (i > 0) linea(MI, yf, MD, yf, 0.4);
      texto(String(h * FILAS_POR_HOJA + i + 1), 0, yf + 8.8, { s: 6.5, centroEn: [MI, MI + colsEq[0]] });
      const e = filas[i];
      if (!e) continue;
      const celdas = [e.equipo, e.marca ?? '', e.modelo ?? '', e.serie ?? '', e.codigo_cmee ?? '', e.laboratorio ?? '', e.accesorios ?? ''];
      let x = MI + colsEq[0];
      celdas.forEach((v, j) => {
        const wcol = colsEq[j + 1];
        const a = ajustar(v, normal, 7.6, wcol - 6);
        texto(a.txt, x + 3, yf + 8.8, { s: a.size });
        x += wcol;
      });
    }

    // ---- requerimiento de calibración ----
    const yReq = yTabla + altoHead + altoCuerpo + 7;
    const altoSub = 11;
    rect(MI, yReq, ANCHO, altoHead + altoSub + altoCuerpo, 5, { borde: OSCURO, grosor: 1 });
    rect(MI, yReq, ANCHO, altoHead, 5, { relleno: OSCURO });
    texto('REQUERIMIENTO DE CALIBRACIÓN', 0, yReq + 9.3, { f: negrita, s: 7.8, color: BLANCO, centroEn: [MI, MD] });
    const wN = 16;
    const wMitad = (ANCHO - wN) / 2;
    const xGen = MI + wN;
    const xEsp = xGen + wMitad;
    texto('GENERAL', 0, yReq + altoHead + 8, { f: negrita, s: 6.8, centroEn: [xGen, xEsp] });
    texto('ESPECÍFICO', 0, yReq + altoHead + 8, { f: negrita, s: 6.8, centroEn: [xEsp, MD] });
    linea(MI, yReq + altoHead + altoSub, MD, yReq + altoHead + altoSub, 0.4);
    linea(xGen, yReq + altoHead, xGen, yReq + altoHead + altoSub + altoCuerpo, 0.4);
    linea(xEsp, yReq + altoHead, xEsp, yReq + altoHead + altoSub + altoCuerpo, 0.4);
    for (let i = 0; i < FILAS_POR_HOJA; i++) {
      const yf = yReq + altoHead + altoSub + altoFila * i;
      if (i > 0) linea(MI, yf, MD, yf, 0.4);
      texto(String(h * FILAS_POR_HOJA + i + 1), 0, yf + 8.8, { s: 6.5, centroEn: [MI, MI + wN] });
      const e = filas[i];
      const general = e?.tipo_requerimiento === 'GENERAL';
      const especifico = e?.tipo_requerimiento === 'ESPECIFICO';
      casilla(xGen + 4, yf + 2, general);
      casilla(xEsp + 4, yf + 2, especifico);
      // El detalle va en la columna marcada; sin marca, en la de "general".
      if (e?.requerimiento) {
        const x0 = (especifico ? xEsp : xGen) + 17;
        const xFin = especifico ? MD : xEsp;
        const a = ajustar(e.requerimiento, normal, 7.5, xFin - x0 - 4);
        texto(a.txt, x0, yf + 8.8, { s: a.size });
      }
    }

    // ---- observaciones ----
    const yObs = yReq + altoHead + altoSub + altoCuerpo + 7;
    const altoObs = 34;
    rect(MI, yObs, ANCHO, altoObs, 6, { borde: OSCURO, grosor: 1 });
    texto('OBSERVACIONES:', MI + 5, yObs + 11, { f: cursiva, s: 7 });
    const xo = MI + 5 + ancho('OBSERVACIONES:', cursiva, 7) + 4;
    linea(xo, yObs + 13, MD - 6, yObs + 13, 0.4, GRIS);
    linea(MI + 6, yObs + 25, MD - 6, yObs + 25, 0.4, GRIS);
    if (datos.observaciones) {
      const l1 = envolver(datos.observaciones, normal, 7.5, MD - xo - 10);
      if (l1[0]) texto(l1[0], xo + 2, yObs + 11, { s: 7.5 });
      const resto = l1.slice(1).join(' ');
      if (resto) {
        const l2 = envolver(resto, normal, 7.5, ANCHO - 14);
        let t = l2[0] ?? '';
        if (l2.length > 1) t = ajustar(l2.join(' '), normal, 7.5, ANCHO - 14).txt;
        texto(t, MI + 7, yObs + 23, { s: 7.5 });
      }
    }

    // ---- almacenamiento / proforma / tiempo / forma de ingreso ----
    const yBl = yObs + altoObs + 7;
    const altoBlHead = 11;
    const altoBlFila = 14;
    const altoBl = altoBlHead + altoBlFila * 2;
    const cols = [ANCHO * 0.34, ANCHO * 0.18, ANCHO * 0.24, ANCHO * 0.24];
    const titulos = ['CONDICIONES DE ALMACENAMIENTO', 'PROFORMA', 'TIEMPO ESTIMADO DE ENTREGA', 'FORMA DE INGRESO'];
    rect(MI, yBl, ANCHO, altoBl, 5, { borde: OSCURO, grosor: 1 });
    rect(MI, yBl, ANCHO, altoBlHead, 5, { relleno: OSCURO });
    let xb = MI;
    cols.forEach((w, j) => {
      texto(titulos[j], 0, yBl + 8, { f: negrita, s: 6.2, color: BLANCO, centroEn: [xb, xb + w] });
      if (j > 0) linea(xb, yBl + altoBlHead, xb, yBl + altoBl, 0.4);
      xb += w;
    });
    const xA = MI;
    const xP = MI + cols[0];
    const xT = xP + cols[1];
    const xF = xT + cols[2];
    // almacenamiento: empresa y guía
    linea(xA, yBl + altoBlHead + altoBlFila, xP, yBl + altoBlHead + altoBlFila, 0.4);
    [['EMPRESA:', datos.ingreso_empresa ?? ''], ['GUÍA #:', datos.ingreso_guia ?? '']].forEach(([et, val], i) => {
      const yf = yBl + altoBlHead + altoBlFila * i + 10;
      texto(et, xA + 4, yf, { s: 6.3 });
      const x0 = xA + 4 + ancho(seguro(et, normal), normal, 6.3) + 4;
      const a = ajustar(val, normal, 7.8, xP - x0 - 4);
      texto(a.txt, x0, yf, { s: a.size });
    });
    // proforma y tiempo de entrega: un valor centrado
    const p = ajustar(datos.proforma ?? '', normal, 8, cols[1] - 8);
    texto(p.txt, 0, yBl + altoBlHead + altoBlFila + 3, { s: p.size, centroEn: [xP, xT] });
    const tEnt = ajustar(datos.tiempo_entrega ?? '', normal, 8, cols[2] - 8);
    texto(tEnt.txt, 0, yBl + altoBlHead + altoBlFila + 3, { s: tEnt.size, centroEn: [xT, xF] });
    // forma de ingreso: directo / courier con casilla
    linea(xF, yBl + altoBlHead + altoBlFila, MD, yBl + altoBlHead + altoBlFila, 0.4);
    [['DIRECTO', datos.forma_ingreso === 'DIRECTO'], ['COURIER', datos.forma_ingreso === 'COURIER']].forEach(([et, marcada], i) => {
      const yf = yBl + altoBlHead + altoBlFila * i;
      texto(et as string, xF + 8, yf + 10, { s: 7 });
      casilla(MD - 18, yf + 3, marcada as boolean);
    });

    // ---- condiciones de trabajo ----
    const yCt = yBl + altoBl + 7;
    rect(MI + 120, yCt, ANCHO - 240, 15, 7, { relleno: OSCURO });
    texto('CONDICIONES DE TRABAJO', 0, yCt + 11, { f: negrita, s: 9.5, color: BLANCO, centroEn: [MI + 120, MD - 120] });
    let yt = yCt + 24;
    CONDICIONES.forEach((c) => {
      envolver(c, normal, 6, ANCHO - 4).forEach((l) => {
        texto(l, MI + 2, yt, { s: 6 });
        yt += 7.2;
      });
    });

    // ---- firmas ----
    // Al ingresar, el cliente ENTREGA el equipo y el CMEE lo RECIBE.
    const yFirma = yt + 3;
    const altoFirma = Math.max(70, Math.min(100, H - 20 - yFirma));
    const mitad = (ANCHO - 12) / 2;
    const bloqueFirma = (x: number, titulo: string, nombre: string, ci: string) => {
      rect(x, yFirma, mitad, altoFirma, 7, { borde: OSCURO, grosor: 1 });
      texto(titulo, 0, yFirma + 11, { f: negrita, s: 7.8, centroEn: [x, x + mitad] });
      const yf = yFirma + altoFirma - 34;
      texto('f)', x + 10, yf, { s: 8 });
      linea(x + 22, yf + 2, x + mitad - 14, yf + 2, 0.5, GRIS);
      texto('NOMBRE:', x + 10, yf + 13, { f: cursiva, s: 7 });
      const xn = x + 10 + ancho('NOMBRE:', cursiva, 7) + 4;
      linea(xn, yf + 15, x + mitad - 14, yf + 15, 0.5, GRIS);
      const n1 = ajustar(nombre, normal, 8.5, x + mitad - 16 - xn);
      texto(n1.txt, xn + 2, yf + 13, { s: n1.size });
      texto('C.I.:', x + 10, yf + 26, { f: cursiva, s: 7 });
      const xci = x + 10 + ancho('C.I.:', cursiva, 7) + 4;
      linea(xci, yf + 28, x + mitad - 14, yf + 28, 0.5, GRIS);
      texto(seguro(ci, normal), xci + 2, yf + 26, { s: 8.5 });
    };
    bloqueFirma(MI, 'ENTREGA CONFORME CLIENTE', datos.cliente_firma_nombre ?? '', datos.cliente_firma_ci ?? '');
    bloqueFirma(MI + mitad + 12, 'RECIBE CONFORME CMEE', datos.cmee_firma_nombre ?? '', datos.cmee_firma_ci ?? '');
    if (h === hojas - 1) {
      // El sello va sobre la línea "f)" de cada recuadro.
      const sello = (x: number): PosicionFirma => ({
        pagina: h,
        x: x + 24,
        y: Y(yFirma + 14),
        ancho: mitad - 48,
        alto: altoFirma - 48,
      });
      alUbicarFirmas?.({ CLIENTE: sello(MI), CMEE: sello(MI + mitad + 12) });
    }

    if (hojas > 1) texto(`Hoja ${h + 1} de ${hojas}`, 0, H - 10, { s: 6.5, color: GRIS, derechaEn: MD });
  }

  return pdf.save();
}
