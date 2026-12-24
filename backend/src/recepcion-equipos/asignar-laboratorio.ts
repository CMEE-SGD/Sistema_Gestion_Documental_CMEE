// RF-24: el Jefe de Departamento Técnico valida cada equipo y le asigna
// laboratorio; el técnico lo sigue asignando el observador.
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { EstadoRecepcion } from '@prisma/client';
import { esJefeDepartamentoTecnico } from '../common/helpers/jefe-tecnico';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { PrismaService } from '../prisma/prisma.service';
import { AsignarLaboratorioDto } from './dto/asignar-laboratorio.dto';

/** Avisa al Jefe de Departamento Técnico que hay equipos sin laboratorio. */
export async function avisarPendientesDeLaboratorio(
  prisma: PrismaService,
  notificaciones: NotificacionesService,
  numeroOrden: string,
  equipoIds: number[],
) {
  if (equipoIds.length === 0) return;
  try {
    const jefes = await prisma.personaPuesto.findMany({
      where: { activo: true, puesto: { nombre: { contains: 'jefe', mode: 'insensitive' } } },
      select: { persona_id: true, puesto: { select: { nombre: true } } },
    });
    const ids = new Set(
      jefes.filter((j) => esJefeDepartamentoTecnico(j.puesto.nombre)).map((j) => j.persona_id),
    );
    for (const id of ids) {
      await notificaciones.crear(
        'recepcion_equipos',
        `La orden ${numeroOrden} espera que asigne laboratorio a ${equipoIds.length} equipo(s).`,
        id,
        equipoIds[0],
      );
    }
  } catch (err) {
    console.error(`[notificaciones] No se pudo avisar de la orden ${numeroOrden}:`, err);
  }
}

export async function asignarLaboratorios(
  prisma: PrismaService,
  notificaciones: NotificacionesService,
  equipoId: number,
  dto: AsignarLaboratorioDto,
  user?: { isGod?: boolean; puesto?: string },
) {
  if (!user?.isGod && !esJefeDepartamentoTecnico(user?.puesto)) {
    throw new ForbiddenException('Solo el Jefe de Departamento Técnico asigna los laboratorios.');
  }
  const equipo = await prisma.equipoRecepcion.findUnique({ where: { id: equipoId } });
  if (!equipo) throw new NotFoundException(`Equipo con ID ${equipoId} no encontrado`);
  if (equipo.estado !== EstadoRecepcion.EN_ESPERA || equipo.tecnico_id != null) {
    throw new BadRequestException(
      'El laboratorio solo se puede cambiar antes de que el equipo tenga técnico asignado.',
    );
  }

  // Un mismo equipo no puede ir dos veces al mismo laboratorio.
  const principalId = equipo.equipo_principal_id ?? equipo.id;
  const otras = await prisma.equipoRecepcion.findMany({
    where: {
      id: { not: equipo.id },
      OR: [{ id: principalId }, { equipo_principal_id: principalId }],
    },
    select: { laboratorio_id: true },
  });
  const usados = new Set(otras.map((o) => o.laboratorio_id));
  for (const a of dto.asignaciones) {
    if (usados.has(a.laboratorio_id)) {
      throw new BadRequestException('Ese equipo ya se calibra en ese laboratorio: elija otro.');
    }
    usados.add(a.laboratorio_id);
  }

  const labIds = dto.asignaciones.map((a) => a.laboratorio_id);
  if ((await prisma.laboratorio.count({ where: { id: { in: labIds } } })) !== labIds.length) {
    throw new BadRequestException('El laboratorio seleccionado no existe.');
  }
  for (const a of dto.asignaciones) {
    if (a.sub_area_id == null) continue;
    const sub = await prisma.subAreaLaboratorio.findUnique({
      where: { id: a.sub_area_id },
      select: { laboratorio_id: true },
    });
    if (sub?.laboratorio_id !== a.laboratorio_id) {
      throw new BadRequestException('La sub-área seleccionada no pertenece a ese laboratorio.');
    }
  }

  const fecha = new Date(
    dto.fecha_ingreso_laboratorio ??
      new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date()),
  );
  const [primera, ...adicionales] = dto.asignaciones;
  const filas = await prisma.$transaction(async (tx) => {
    const asignadas = [
      await tx.equipoRecepcion.update({
        where: { id: equipo.id },
        data: {
          laboratorio_id: primera.laboratorio_id,
          sub_area_id: primera.sub_area_id ?? null,
          fecha_ingreso_laboratorio: fecha,
        },
      }),
    ];
    for (const a of adicionales) {
      asignadas.push(
        await tx.equipoRecepcion.create({
          data: {
            orden_trabajo_id: equipo.orden_trabajo_id,
            equipo_principal_id: principalId,
            equipo_descripcion: equipo.equipo_descripcion,
            marca: equipo.marca,
            modelo: equipo.modelo,
            codigo_serie: equipo.codigo_serie,
            codigo_cmee: equipo.codigo_cmee,
            accesorios: equipo.accesorios,
            requerimientos_calibracion: equipo.requerimientos_calibracion,
            tipo_requerimiento: equipo.tipo_requerimiento,
            laboratorio_id: a.laboratorio_id,
            sub_area_id: a.sub_area_id ?? null,
            fecha_ingreso_laboratorio: fecha,
          },
        }),
      );
    }
    return asignadas;
  });

  // El observador de cada laboratorio es quien asigna el técnico.
  try {
    for (const fila of filas) {
      const observadores = await prisma.personaPuesto.findMany({
        where: {
          activo: true,
          puesto: { nombre: { contains: 'observador', mode: 'insensitive' } },
          departamento: { laboratorio_id: fila.laboratorio_id },
        },
        select: { persona_id: true },
      });
      for (const id of new Set(observadores.map((o) => o.persona_id))) {
        await notificaciones.crear(
          'recepcion_equipos',
          `Equipo "${fila.equipo_descripcion}" asignado a su laboratorio: falta el técnico.`,
          id,
          fila.id,
        );
      }
    }
  } catch (err) {
    console.error(`[notificaciones] No se pudo avisar la asignación del equipo ${equipo.id}:`, err);
  }
  notificaciones.notificarRecepcionActualizada();
  return filas;
}
