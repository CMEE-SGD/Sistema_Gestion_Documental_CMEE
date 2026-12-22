// Misma regla que en el formulario de personas: si son 10 dígitos deben ser una
// cédula ecuatoriana válida (módulo 10); otros documentos (pasaporte) se aceptan.
import { ValidationOptions, registerDecorator } from 'class-validator';

export function validarCedula(cedula: string): boolean {
  if (!/^\d{10}$/.test(cedula)) return false;
  const d = cedula.split('').map(Number);
  if (d[2] > 5) return false;
  const provincia = Number(cedula.slice(0, 2));
  if ((provincia < 1 || provincia > 24) && provincia !== 30) return false;
  const suma = d.slice(0, 9).reduce((a, v, i) => {
    const r = v * (i % 2 === 0 ? 2 : 1);
    return a + (r > 9 ? r - 9 : r);
  }, 0);
  return d[9] === (10 - (suma % 10)) % 10;
}

export function CedulaValida(opciones?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'cedulaValida',
      target: object.constructor,
      propertyName,
      options: { message: `La cédula ingresada no es válida (${propertyName}).`, ...opciones },
      validator: {
        validate: (v: unknown) =>
          typeof v !== 'string' || !/^\d{10}$/.test(v.trim()) || validarCedula(v.trim()),
      },
    });
}
