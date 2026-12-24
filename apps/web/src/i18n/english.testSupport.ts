import { createInstance, type TFunction } from 'i18next';

/** English from the inline defaults, its plurals resolved as the app resolves them. */
export function englishT(): TFunction {
  const instance = createInstance();
  void instance.init({ lng: 'en', resources: {}, initImmediate: false });
  return instance.t.bind(instance) as TFunction;
}
