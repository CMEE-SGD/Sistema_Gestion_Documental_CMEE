import type { PrismaService } from '../../prisma/prisma.service';

/** Personas con un puesto activo de Servicio al Cliente. */
export async function personasServicioAlCliente(prisma: PrismaService): Promise<number[]> {
  const puestos = await prisma.personaPuesto.findMany({
    where: {
      activo: true,
      puesto: { nombre: { contains: 'servicio al cliente', mode: 'insensitive' } },
    },
    select: { persona_id: true },
  });
  return puestos.map((p) => p.persona_id);
}
