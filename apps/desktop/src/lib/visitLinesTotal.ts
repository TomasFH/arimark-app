import { merchFormLineToDraft, merchVisitTotal, resolveMerchVisitLine, type MerchVisitFormLine } from '@carniceria/shared'

/**
 * Lo que suma la visita mientras se carga: los productos completos, con la misma
 * cuenta que al guardar. Lo que falta completar todavía no suma.
 */
export function visitLinesTotalSoFar(lines: readonly MerchVisitFormLine[]): number {
  return merchVisitTotal(lines.flatMap((line, sortOrder) => {
    const draft = merchFormLineToDraft(line)
    if ('error' in draft) return []
    const resolved = resolveMerchVisitLine(draft, { id: line.key, sortOrder })
    return resolved.ok ? [resolved.line] : []
  }))
}
