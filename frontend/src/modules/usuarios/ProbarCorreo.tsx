// Comprueba la cuenta de correo de la plataforma: se envía un mensaje a sí misma.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Mail } from 'lucide-react';
import api from '../../core/api/axios';

export default function ProbarCorreo() {
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState('');

  const { data: estado } = useQuery({
    queryKey: ['correo-estado'],
    queryFn: async () => {
      const r = await api.get<{ configurado: boolean; remitente: string | null }>('/correo/estado', {
        validateStatus: () => true,
      });
      return r.status === 200 ? r.data : null;
    },
  });
  if (!estado) return null;

  const probar = async () => {
    setEnviando(true);
    setResultado('');
    try {
      const r = await api.post<{ destinatario?: string; message?: string }>('/correo/prueba', {}, {
        validateStatus: () => true,
      });
      setResultado(
        r.status < 400 ? `Enviado. Revise la bandeja de ${r.data.destinatario}.` : r.data.message || 'No se pudo enviar.',
      );
    } catch {
      setResultado('No se pudo enviar. Revise su conexión.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="mb-6 rounded-lg border border-border bg-card p-6 shadow-sm">
      <p className="text-sm font-semibold text-foreground">Correo de la plataforma</p>
      <p className="mb-3 text-xs text-muted-foreground">
        {estado.configurado ? `Cuenta: ${estado.remitente}` : 'Sin configurar en el servidor (faltan los datos SMTP).'}
      </p>
      <button
        type="button"
        disabled={!estado.configurado || enviando}
        onClick={() => void probar()}
        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent disabled:opacity-60"
      >
        {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
        Enviar correo de prueba
      </button>
      {resultado && <p className="mt-2 text-sm">{resultado}</p>}
    </div>
  );
}
