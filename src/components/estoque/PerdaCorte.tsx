import { useMemo, useState } from 'react'
import type { Insumo } from '@/lib/types'
import { TIPOS_INSUMO, lerNumero, numero } from '@/lib/estoque'
import { mensagemErro } from '@/hooks/useAoVivo'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Entrada, Rotulo } from '@/components/ui/campo'
import { cn } from '@/lib/utils'

const texto = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','))

/**
 * Perda de corte: um percentual geral e, se algum insumo perder mais (ou
 * menos), o dele. A baixa do pedido soma a perda ao que a lista técnica dá.
 * Peça e acessório contados em unidade não entram: não se perde no corte.
 */
export function PerdaCorte({
  insumos, perdaGeral, onFechar, onSalvar,
}: {
  insumos: Insumo[]
  perdaGeral: number
  onFechar: () => void
  onSalvar: (geral: number, itens: { insumo: number; perda_pct: number | null }[]) => Promise<void>
}) {
  const lista = useMemo(
    () =>
      insumos
        .filter((i) => i.ativo && i.unidade !== 'un')
        .sort(
          (a, b) =>
            TIPOS_INSUMO.findIndex((t) => t.id === a.tipo) - TIPOS_INSUMO.findIndex((t) => t.id === b.tipo) ||
            a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }),
        ),
    [insumos],
  )
  const [geral, setGeral] = useState(texto(perdaGeral))
  const [proprias, setProprias] = useState<Record<number, string>>(() =>
    Object.fromEntries(lista.map((i) => [i.id, texto(i.perda_pct)])),
  )
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const valorGeral = geral.trim() ? lerNumero(geral) : 0
  const geralOk = Number.isFinite(valorGeral) && valorGeral >= 0 && valorGeral <= 100
  const lerPropria = (t: string) => (t.trim() ? lerNumero(t) : null)
  const invalidos = lista.filter((i) => {
    const v = lerPropria(proprias[i.id] ?? '')
    return v != null && !(Number.isFinite(v) && v >= 0 && v <= 100)
  })

  async function salvar() {
    if (!geralOk || invalidos.length) {
      setErro('A perda precisa ser um número entre 0 e 100.')
      return
    }
    setSalvando(true)
    setErro(null)
    try {
      await onSalvar(
        valorGeral,
        lista.map((i) => ({ insumo: i.id, perda_pct: lerPropria(proprias[i.id] ?? '') })),
      )
      onFechar()
    } catch (e) {
      setErro(mensagemErro(e))
      setSalvando(false)
    }
  }

  return (
    <Modal
      aberto
      titulo="Perda de corte"
      onFechar={onFechar}
      largura="sm:max-w-xl"
      rodape={
        <>
          <Button variant="outline" size="sm" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button size="sm" onClick={salvar} disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <p className="text-[14px] text-muted">
        Quanto se perde ao cortar barra, tubo e chapa. A baixa de cada pedido soma essa porcentagem ao que a lista técnica calcula.
      </p>

      <div className="mt-4 flex items-end gap-3">
        <div className="w-36">
          <Rotulo htmlFor="perda-geral">Perda geral</Rotulo>
          <div className="relative">
            <Entrada
              id="perda-geral"
              inputMode="decimal"
              value={geral}
              onChange={(e) => setGeral(e.target.value)}
              className={cn('pr-8 text-right', !geralOk && 'border-warn')}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[14px] text-muted">%</span>
          </div>
        </div>
        <p className="pb-2 text-[13px] text-muted">Vale para todos, menos os que têm perda própria abaixo.</p>
      </div>

      <p className="mb-1 mt-5 text-[13px] font-medium text-body">Perda própria (deixe em branco para usar a geral)</p>
      <ul className="max-h-[42vh] divide-y divide-hair overflow-y-auto rounded-md border border-hair">
        {lista.map((i) => {
          const t = proprias[i.id] ?? ''
          const v = lerPropria(t)
          const ruim = v != null && !(Number.isFinite(v) && v >= 0 && v <= 100)
          return (
            <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate text-[14px] text-ink">{i.nome}</span>
                <span className="block text-[12px] text-faint">
                  {v == null ? `usa a geral (${numero(Number.isFinite(valorGeral) ? valorGeral : 0, 2)}%)` : 'perda própria'}
                </span>
              </span>
              <div className="relative w-24 shrink-0">
                <Entrada
                  aria-label={`Perda de ${i.nome}`}
                  inputMode="decimal"
                  value={t}
                  placeholder="—"
                  onChange={(e) => setProprias((x) => ({ ...x, [i.id]: e.target.value }))}
                  className={cn('h-9 pr-7 text-right', ruim && 'border-warn')}
                />
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[13px] text-muted">%</span>
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-[12px] text-faint">Peças e acessórios contados em unidade (tampas, parafusos, giratório) não têm perda de corte.</p>
      {erro && <p className="mt-3 text-[13px] font-medium text-warn">{erro}</p>}
    </Modal>
  )
}
