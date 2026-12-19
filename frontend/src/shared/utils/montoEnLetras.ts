// Monto en letras para documentos comerciales:
// 690 → "SEISCIENTOS NOVENTA CON 00/100 DÓLARES AMERICANOS (USD)".

const UNIDADES = [
  '', 'UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE',
  'DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISÉIS', 'DIECISIETE',
  'DIECIOCHO', 'DIECINUEVE', 'VEINTE', 'VEINTIUNO', 'VEINTIDÓS', 'VEINTITRÉS',
  'VEINTICUATRO', 'VEINTICINCO', 'VEINTISÉIS', 'VEINTISIETE', 'VEINTIOCHO',
  'VEINTINUEVE',
];
const DECENAS = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
const CENTENAS = [
  '', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS',
  'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS',
];

/** 1–999 */
function centenas(n: number): string {
  if (n === 100) return 'CIEN';
  const c = Math.floor(n / 100);
  const resto = n % 100;
  const fin =
    resto < 30
      ? UNIDADES[resto]
      : DECENAS[Math.floor(resto / 10)] + (resto % 10 ? ` Y ${UNIDADES[resto % 10]}` : '');
  return [CENTENAS[c], fin].filter(Boolean).join(' ');
}

/** "UNO" se apocopa delante de MIL, MILLONES y la moneda. */
const apocopar = (t: string) => t.replace(/VEINTIUNO$/, 'VEINTIÚN').replace(/UNO$/, 'UN');

function enteroEnLetras(n: number): string {
  if (n === 0) return 'CERO';
  const millones = Math.floor(n / 1_000_000);
  const miles = Math.floor((n % 1_000_000) / 1000);
  const resto = n % 1000;
  const partes: string[] = [];
  if (millones) {
    partes.push(millones === 1 ? 'UN MILLÓN' : `${apocopar(enteroEnLetras(millones))} MILLONES`);
  }
  if (miles) partes.push(miles === 1 ? 'MIL' : `${apocopar(centenas(miles))} MIL`);
  if (resto) partes.push(centenas(resto));
  return partes.join(' ');
}

export function montoEnLetras(monto: number): string {
  const totalCentavos = Math.round(monto * 100);
  const entero = Math.floor(totalCentavos / 100);
  const centavos = String(totalCentavos % 100).padStart(2, '0');
  const moneda = entero === 1 ? 'DÓLAR AMERICANO' : 'DÓLARES AMERICANOS';
  const de = entero >= 1_000_000 && entero % 1_000_000 === 0 ? 'DE ' : '';
  return `${apocopar(enteroEnLetras(entero))} CON ${centavos}/100 ${de}${moneda} (USD)`;
}
