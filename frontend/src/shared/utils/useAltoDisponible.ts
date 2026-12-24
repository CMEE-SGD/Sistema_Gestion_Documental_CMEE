import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Alto que le queda a un bloque desde donde empieza hasta el borde inferior de
 * la ventana, para darle su propio desplazamiento. Se recalcula si cambia la
 * ventana o lo que hay encima.
 */
export function useAltoDisponible(minimo = 240, margen = 16) {
  const ref = useRef<HTMLDivElement>(null);
  const [alto, setAlto] = useState<number>();

  useLayoutEffect(() => {
    const medir = () => {
      const caja = ref.current;
      if (!caja) return;
      const inicio = caja.getBoundingClientRect().top + window.scrollY;
      setAlto(Math.max(Math.floor(window.innerHeight - inicio - margen), minimo));
    };
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(document.body);
    window.addEventListener('resize', medir);
    return () => {
      observador.disconnect();
      window.removeEventListener('resize', medir);
    };
  }, [minimo, margen]);

  return { ref, alto };
}
