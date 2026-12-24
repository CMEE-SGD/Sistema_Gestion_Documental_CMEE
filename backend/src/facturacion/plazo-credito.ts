// RF-08: un plazo mayor a 30 días solo se puede facturar si el Director aprobó
// una solicitud de crédito para esa orden por ese plazo (o uno mayor).
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const PLAZO_SIN_APROBACION = 30;

export async function validarPlazoCredito(
  prisma: PrismaService,
  ordenId: number | null | undefined,
  plazo: number,
) {
  if (plazo <= PLAZO_SIN_APROBACION) return;
  if (ordenId) {
    const aprobada = await prisma.solicitudCredito.findFirst({
      where: { orden_id: ordenId, estado: 'APROBADA', plazo_dias: { gte: plazo } },
      select: { id: true },
    });
    if (aprobada) return;
  }
  throw new BadRequestException(
    `Un plazo de ${plazo} días necesita la aprobación del Director. ` +
      (ordenId
        ? 'Registre la solicitud en Gestión Financiera → Créditos.'
        : 'Factúrelo desde una orden de trabajo que tenga el crédito aprobado.'),
  );
}
