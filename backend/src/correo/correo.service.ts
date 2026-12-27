// Envío por SMTP. Se configura con las variables SMTP_* (las mismas que la
// revista Chasqui). Sin SMTP_HOST no se envía nada y se avisa a quien lo intenta.
import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createTransport } from 'nodemailer';

export interface Adjunto {
  /** Id del certificado, cuando el adjunto es uno: permite renombrarlo. */
  id?: number;
  nombre: string;
  contenido: Buffer;
}

export interface Mensaje {
  para: string;
  asunto: string;
  /** Párrafos en texto plano; la versión HTML se arma a partir de ellos. */
  parrafos: string[];
  enlace?: { texto: string; url: string };
  adjuntos?: Adjunto[];
}

const INSTITUCION = 'Centro de Metrología del Ejército Ecuatoriano';

const escapar = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

@Injectable()
export class CorreoService {
  private readonly logger = new Logger(CorreoService.name);

  private configuracion() {
    const host = process.env.SMTP_HOST?.trim();
    if (!host) return null;
    const puerto = Number(process.env.SMTP_PUERTO) || 465;
    const usuario = process.env.SMTP_USUARIO?.trim() ?? '';
    return {
      host,
      puerto,
      seguro: (process.env.SMTP_SEGURO?.trim().toLowerCase() || String(puerto === 465)) === 'true',
      usuario,
      clave: process.env.SMTP_CLAVE ?? '',
      remitente: process.env.CORREO_REMITENTE?.trim() || usuario,
    };
  }

  estado() {
    const c = this.configuracion();
    return { configurado: !!c, remitente: c?.remitente ?? null };
  }

  async enviar(mensaje: Mensaje): Promise<void> {
    const c = this.configuracion();
    if (!c) {
      throw new ServiceUnavailableException(
        'El correo todavía no está configurado en el servidor (faltan los datos SMTP).',
      );
    }
    const transporte = createTransport({
      host: c.host,
      port: c.puerto,
      secure: c.seguro,
      requireTLS: !c.seguro, // nunca se envía la clave sin cifrar
      ...(c.usuario ? { auth: { user: c.usuario, pass: c.clave } } : {}),
      tls: { minVersion: 'TLSv1.2' as const },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    });
    const { parrafos, enlace } = mensaje;
    const cierre = `${INSTITUCION}\nEste mensaje se envió desde la plataforma del Centro.`;
    try {
      await transporte.sendMail({
        from: { name: INSTITUCION, address: c.remitente },
        to: mensaje.para,
        subject: mensaje.asunto,
        text: [...parrafos, enlace ? `${enlace.texto}: ${enlace.url}` : '', cierre]
          .filter(Boolean)
          .join('\n\n'),
        html:
          parrafos.map((p) => `<p>${escapar(p).replace(/\n/g, '<br>')}</p>`).join('') +
          (enlace ? `<p><a href="${escapar(enlace.url)}">${escapar(enlace.texto)}</a></p>` : '') +
          `<p style="color:#555">${escapar(cierre).replace('\n', '<br>')}</p>`,
        attachments: mensaje.adjuntos?.map((a) => ({ filename: a.nombre, content: a.contenido })),
      });
    } catch (error: any) {
      this.logger.error(`No se pudo enviar "${mensaje.asunto}": ${error?.code} ${error?.message}`);
      throw new BadGatewayException(
        error?.code === 'EAUTH'
          ? 'El servidor de correo rechazó el usuario o la contraseña de la cuenta.'
          : 'No se pudo enviar el correo. Intente de nuevo en unos minutos.',
      );
    }
  }
}
