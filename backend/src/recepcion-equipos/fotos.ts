// Fotos del equipo al ingresar (RF-16). Se suben antes de guardar la orden y
// quedan "sueltas" (sin equipo) hasta que la orden las reclama por su id.
import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { join } from 'path';

export const CARPETA_FOTOS = 'recepcion/fotos';
const DIRECTORIO = join(process.cwd(), 'uploads', CARPETA_FOTOS);

/** Fotos obligatorias por equipo; FOTOS_MINIMAS_INGRESO=0 lo desactiva. */
export function fotosMinimas(): number {
  const n = Number(process.env.FOTOS_MINIMAS_INGRESO ?? 1);
  return Number.isInteger(n) && n >= 0 ? n : 1;
}

export function exigirFotos(cantidad: number, equipo: string) {
  const minimo = fotosMinimas();
  if (cantidad < minimo) {
    throw new BadRequestException(
      `El equipo "${equipo}" necesita al menos ${minimo} foto(s) de su estado al ingresar.`,
    );
  }
}

/** Se mira el contenido, no el nombre ni el tipo que dice el navegador. */
function extension(b: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}

export async function guardarArchivoFoto(contenido: Buffer | undefined): Promise<string> {
  const ext = contenido ? extension(contenido) : null;
  if (!ext) throw new BadRequestException('La foto debe ser una imagen JPG, PNG o WEBP.');
  await mkdir(DIRECTORIO, { recursive: true });
  const nombre = `${randomUUID()}.${ext}`;
  await writeFile(join(DIRECTORIO, nombre), contenido!);
  return nombre;
}

export async function borrarArchivosFoto(fotos: { archivo: string }[]) {
  await Promise.all(fotos.map((f) => unlink(join(DIRECTORIO, f.archivo)).catch(() => undefined)));
}
