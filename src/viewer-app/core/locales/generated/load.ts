import { LocaleType, type ILanguagePack } from '@univerjs/core'

const loaders: Partial<Record<LocaleType, () => Promise<ILanguagePack>>> = {
  [LocaleType.EN_US]: () => import('./en-US.js').then(({ default: load }) => load()),
  [LocaleType.FR_FR]: () => import('./fr-FR.js').then(({ default: load }) => load()),
  [LocaleType.ZH_CN]: () => import('./zh-CN.js').then(({ default: load }) => load()),
  [LocaleType.RU_RU]: () => import('./ru-RU.js').then(({ default: load }) => load()),
  [LocaleType.ZH_TW]: () => import('./zh-TW.js').then(({ default: load }) => load()),
  [LocaleType.ZH_HK]: () => import('./zh-HK.js').then(({ default: load }) => load()),
  [LocaleType.VI_VN]: () => import('./vi-VN.js').then(({ default: load }) => load()),
  [LocaleType.JA_JP]: () => import('./ja-JP.js').then(({ default: load }) => load()),
  [LocaleType.KO_KR]: () => import('./ko-KR.js').then(({ default: load }) => load()),
  [LocaleType.ES_ES]: () => import('./es-ES.js').then(({ default: load }) => load()),
  [LocaleType.CA_ES]: () => import('./ca-ES.js').then(({ default: load }) => load()),
  [LocaleType.SK_SK]: () => import('./sk-SK.js').then(({ default: load }) => load()),
  [LocaleType.PT_BR]: () => import('./pt-BR.js').then(({ default: load }) => load()),
  [LocaleType.DE_DE]: () => import('./de-DE.js').then(({ default: load }) => load()),
  [LocaleType.IT_IT]: () => import('./it-IT.js').then(({ default: load }) => load()),
  [LocaleType.ID_ID]: () => import('./id-ID.js').then(({ default: load }) => load()),
  [LocaleType.PL_PL]: () => import('./pl-PL.js').then(({ default: load }) => load())
}

const cache = new Map<LocaleType, Promise<ILanguagePack>>()

export function loadViewerLocale(locale: LocaleType): Promise<ILanguagePack> {
  const cached = cache.get(locale)
  if (cached !== undefined) {
    return cached
  }
  const loader = loaders[locale]
  if (loader === undefined) {
    return Promise.reject(new Error(`Unsupported Gateway Viewer locale: ${locale}`))
  }
  const pending = loader().catch((error: unknown) => {
    cache.delete(locale)
    throw error
  })
  cache.set(locale, pending)
  return pending
}
