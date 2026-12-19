import { useQueryClient } from '@tanstack/react-query';
import api from '../../../core/api/axios';
import { Acta, RolFirmaActa } from '../actas';
import { generarActaPdf } from '../actaEntregaPdf';
import FirmarEntregaModal from './FirmarEntregaModal';

const CONSULTAS = [
  'inventario-actas', 'inventario-acta', 'inventario-productos',
  'inventario-producto', 'inventario-movimientos', 'inventario-alertas',
];

/** Firma de un acta de salida de insumos. */
export default function FirmarActaModal({ acta, rol, onClose }: { acta: Acta; rol: RolFirmaActa; onClose: () => void }) {
  const queryClient = useQueryClient();
  return (
    <FirmarEntregaModal
      codigo={acta.codigo}
      codigoVerificacion={acta.codigo_verificacion}
      rol={rol}
      urlFirmar={`/inventario/actas/${acta.id}/firmar`}
      mensajeExito={rol === 'RECIBE' ? 'Entrega completada: el stock se descontó.' : 'Firma registrada.'}
      obtenerDocumento={async () =>
        acta.firmas.length === 0
          ? generarActaPdf(acta)
          : new Uint8Array((await api.get(`/inventario/actas/${acta.id}/pdf`, { responseType: 'arraybuffer' })).data)
      }
      onFirmado={() => CONSULTAS.forEach((k) => void queryClient.invalidateQueries({ queryKey: [k] }))}
      onClose={onClose}
    />
  );
}
