// Códigos automáticos del inventario: prefijo + correlativo de 3 dígitos
// (INS001, INS002… para insumos de la categoría "Insumos"; BI001… para bienes).
import { Prisma } from '@prisma/client';

/** Prefijo de los bienes y equipos. */
export const PREFIJO_BIEN = 'BI';

/**
 * Primeras 3 letras del nombre de la categoría, en mayúsculas y sin tildes.
 * Si el nombre tiene menos de 3 letras se completa con "X".
 */
export const prefijoDeCategoria = (nombre: string): string =>
  nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 3)
    .padEnd(3, 'X');

/**
 * Siguiente código del prefijo, mirando todos los existentes (incluidos los
 * dados de baja, para no reutilizar un número). Categorías con las mismas tres
 * letras comparten la numeración, así el código nunca se repite.
 */
export const siguienteCodigo = (prefijo: string, existentes: string[]): string => {
  const patron = new RegExp(`^${prefijo}(\\d+)$`, 'i');
  const mayor = existentes.reduce((max, codigo) => {
    const n = patron.exec(codigo)?.[1];
    return n ? Math.max(max, Number(n)) : max;
  }, 0);
  return `${prefijo}${String(mayor + 1).padStart(3, '0')}`;
};

/**
 * Ejecuta un alta que genera su código y la reintenta si otra alta simultánea
 * tomó el mismo número.
 */
export async function conCodigoUnico<T>(crear: () => Promise<T>): Promise<T> {
  for (let intento = 1; ; intento += 1) {
    try {
      return await crear();
    } catch (error) {
      const repetido =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      if (!repetido || intento >= 5) throw error;
    }
  }
}
