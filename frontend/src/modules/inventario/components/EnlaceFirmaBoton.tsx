import { useState } from 'react';
import { Copy, Link2, Loader2 } from 'lucide-react';
import api from '../../../core/api/axios';
import { Modal } from '../../../shared/components/molecules/Modal';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import { btnPrimarioCls, btnSecundarioCls, inputCls } from '../inventarioUtils';
import { PersonaActa, nombreCompleto } from '../actas';

interface Enlace {
  token: string;
  expira_en: string;
  persona: PersonaActa;
}

/**
 * Genera el enlace de firma para quien debe firmar ahora el acta, cuando esa
 * persona no entra al sistema. El enlace se muestra una sola vez.
 */
export default function EnlaceFirmaBoton({ url, codigo }: { url: string; codigo: string }) {
  const { alert } = useAlert();
  const { toast } = useToast();
  const [enlace, setEnlace] = useState<Enlace | null>(null);
  const [generando, setGenerando] = useState(false);
  const direccion = enlace ? `${window.location.origin}/firmar-acta/${enlace.token}` : '';

  const generar = async () => {
    setGenerando(true);
    try {
      setEnlace((await api.post(url)).data);
    } catch (err: unknown) {
      const m = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      await alert({ message: m || 'No se pudo generar el enlace.' });
    } finally {
      setGenerando(false);
    }
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(direccion);
      toast({ message: 'Enlace copiado.' });
    } catch {
      // Sin HTTPS el navegador no permite copiar: se copia a mano.
      await alert({ message: 'Seleccione el enlace y cópielo manualmente.' });
    }
  };

  return (
    <>
      <button type="button" onClick={generar} disabled={generando} className={btnSecundarioCls}>
        {generando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
        Enlace de firma
      </button>
      {enlace && (
        <Modal isOpen onClose={() => setEnlace(null)} title={`Enlace de firma — ${codigo}`}>
          <div className="space-y-3 text-sm text-slate-600">
            <p>
              Envíe este enlace <strong>solo</strong> a <strong>{nombreCompleto(enlace.persona)}</strong>. Para firmar
              necesitará su número de cédula y su certificado de firma electrónica (.p12).
            </p>
            <input readOnly className={`${inputCls} font-mono text-xs`} value={direccion} onFocus={(e) => e.target.select()} aria-label="Enlace de firma" />
            <p className="text-xs text-slate-400">
              Sirve una sola vez y vence el {new Date(enlace.expira_en).toLocaleString('es-EC')}. Al generar otro, este
              deja de funcionar. No se volverá a mostrar.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setEnlace(null)} className={btnSecundarioCls}>Cerrar</button>
              <button type="button" onClick={copiar} className={btnPrimarioCls}><Copy className="h-4 w-4" /> Copiar</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
