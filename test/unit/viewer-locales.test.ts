import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CONTENT_LOCALES,
  loadContentLocale
} from '../../src/viewer-support/render-preset/locales/generated/load.ts'

const REPO_ROOT = resolve(import.meta.dirname, '../..')
const RENDER_PRESET_ROOT = resolve(REPO_ROOT, 'src/viewer-support/render-preset')

const EXCLUDED_LOCALE_PACKAGES = new Set([
  // License plugin has its own internal strings and is intentionally excluded in univer-pro examples.
  '@univerjs-pro/license',
  // Re-exported by @univerjs-pro/embed-ui/locale/*.
  '@univerjs-pro/embed-unit-ui'
])

const EXCLUDED_STYLE_PACKAGES = new Set([
  // All selectors are already covered by @univerjs-pro/embed-ui/lib/index.css.
  '@univerjs-pro/embed-unit-ui'
])

interface PackageManifest {
  dependencies?: Record<string, string>
  exports?: Record<string, unknown>
}

function collectReachableSdkPackages(): Map<string, string> {
  const entrySource = readFileSync(resolve(RENDER_PRESET_ROOT, 'index.ts'), 'utf8')
  const rootRequire = createRequire(resolve(REPO_ROOT, 'package.json'))
  const seedPackages = new Set<string>()
  const importPattern = /from\s+['"](@univerjs(?:-pro)?\/[^/'"]+)['"]/g
  for (const match of entrySource.matchAll(importPattern)) {
    const packageName = match[1]
    if (packageName !== undefined) {
      seedPackages.add(packageName)
    }
  }

  const visited = new Map<string, string>()
  const queue: Array<{ packageName: string; fromRequire: NodeRequire }> = [...seedPackages].map(
    (packageName) => ({ packageName, fromRequire: rootRequire })
  )

  while (queue.length > 0) {
    const next = queue.shift()
    if (next === undefined || visited.has(next.packageName)) {
      continue
    }

    let manifestPath: string
    try {
      manifestPath = next.fromRequire.resolve(`${next.packageName}/package.json`)
    } catch {
      continue
    }

    visited.set(next.packageName, manifestPath)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PackageManifest
    const packageRequire = createRequire(manifestPath)
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
      if (
        (dependency.startsWith('@univerjs/') || dependency.startsWith('@univerjs-pro/')) &&
        !visited.has(dependency)
      ) {
        queue.push({ packageName: dependency, fromRequire: packageRequire })
      }
    }
  }

  return visited
}

describe('viewer render-preset SDK locales and styles', () => {
  it('loads transitive Find & Replace, formula, and Sheets permission locales', async () => {
    const zhCN = await loadContentLocale('zh-CN')
    const enUS = await loadContentLocale('en-US')

    expect(zhCN).toHaveProperty(['find-replace', 'toolbar'], '查找替换')
    expect(enUS).toHaveProperty(['find-replace', 'toolbar'], 'Find & replace')
    expect(zhCN).toHaveProperty([
      'engine-formula',
      'functionList',
      'ARRAY_CONSTRAIN',
      'description'
    ])
    expect(zhCN).toHaveProperty(['sheets-drawing', 'permission', 'editErr'])
    expect(zhCN).toHaveProperty(['sheets-note', 'permission', 'editErr'])
    expect(zhCN).toHaveProperty(['sheets-numfmt', 'permission', 'setStyleErr'])
    expect(zhCN).toHaveProperty(['sheets-thread-comment', 'permission', 'commentErr'])
  })

  it('covers every reachable render-preset SDK locale export and non-empty stylesheet', () => {
    const reachable = collectReachableSdkPackages()
    const stylesSource = readFileSync(resolve(RENDER_PRESET_ROOT, 'styles.css'), 'utf8')
    const localeSources = new Map(
      CONTENT_LOCALES.map((locale) => [
        locale,
        readFileSync(resolve(RENDER_PRESET_ROOT, `locales/generated/${locale}.ts`), 'utf8')
      ])
    )

    const missingLocales: string[] = []
    const missingStyles: string[] = []

    for (const [packageName, manifestPath] of [...reachable.entries()].toSorted(([a], [b]) =>
      a.localeCompare(b)
    )) {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PackageManifest
      const exportsField = manifest.exports ?? {}

      if (!EXCLUDED_LOCALE_PACKAGES.has(packageName) && './locale/*' in exportsField) {
        for (const locale of CONTENT_LOCALES) {
          const source = localeSources.get(locale) ?? ''
          if (!source.includes(`'${packageName}/locale/${locale}'`)) {
            missingLocales.push(`${packageName} (${locale})`)
          }
        }
      }

      if (!EXCLUDED_STYLE_PACKAGES.has(packageName)) {
        const cssPath = resolve(dirname(manifestPath), 'lib/index.css')
        if (existsSync(cssPath) && readFileSync(cssPath, 'utf8').trim().length > 0) {
          if (!stylesSource.includes(`'${packageName}/lib/index.css'`)) {
            missingStyles.push(packageName)
          }
        }
      }
    }

    expect(missingLocales).toEqual([])
    expect(missingStyles).toEqual([])
  })

  it('keeps generated locale modules in sync with the generator script', () => {
    expect(() =>
      execFileSync(
        process.execPath,
        [resolve(REPO_ROOT, 'scripts/generate-viewer-content-locales.mjs'), '--check'],
        { encoding: 'utf8' }
      )
    ).not.toThrow()
  })
})
