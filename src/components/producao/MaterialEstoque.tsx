import { useState } from 'react'
import { Boxes, RotateCcw, TriangleAlert } from 'lucide-react'
import type { Insumo, Movimento, Pedido } from '@/lib/types'
import { itensParaBaixa, type Consumo } from '@/lib/baixa'
import { emBarras, numero, qtd } from '@/lib/estoque'
import { desde } from '@/lib/format'
import { mensagemErro } from '@/hooks/useAoVivo'
import type { useBaixaPedido } from '@/hooks/useBaixa'
import { Button } from '@/components/ui/button'
import { Painel } from '@/components/ui/page'
import { cn } from '@/lib/utils'

type Baixa = ReturnType<typeof useBaixaPedido>

/** "≈ 1,3 barras de 6 m" só quando usa um pedaço que vale a pena contar em barras */
const emBarrasSeVale = (q: number, i: Insumo | undefined) => (i?.por_compra && q >= 0.3 * i.por_compra ? emBarras(q, i) : null)

/** "Inclui 5% de perda de corte" (ou as perdas diferentes de cada insumo) */
function textoPerda(c: Consumo) {
  const perdas = [...new Set(c.itens.map((i) => i.perda_pct))]
  if (!perdas.length) return null
  if (perdas.length === 1) return perdas[0] > 0 ? `Inclui ${numero(perdas[0], 2)}% de perda de corte.` : 'Sem perda de corte (defina em Estoque).'
  return 'Inclui a perda de corte de cada insumo.'
}

function Avisos({ avisos }: { avisos: string[] }) {
  if (!avisos.length) return null
  return (
    <ul className="mt-3 space-y-1 rounded-md bg-palha-tint px-3 py-2 text-[13px] text-palha">
      {avisos.map((a) => (
        <li key={a}>{a}</li>
      ))}
    </ul>
  )
}

/** Dentro da janela "Iniciar produção": o que vai sair do estoque e o que falta */
export function ResumoBaixa({ consumo }: { consumo: Consumo }) {
  const faltas = consumo.itens.filter((i) => i.falta > 0)
  return (
    <div className="mt-4">
      <p className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-body">
        <Boxes className="h-4 w-4 text-muted" strokeWidth={1.75} />
        Sai do estoque ao confirmar
      </p>
      {consumo.itens.length > 0 ? (
        <ul className="divide-y divide-hair rounded-md border border-hair text-[13px]">
          {consumo.itens.map((i) => (
            <li key={i.insumo_id} className="flex items-baseline justify-between gap-3 px-3 py-1.5">
              <span className="min-w-0 truncate text-ink">{i.insumo?.nome ?? `Insumo ${i.insumo_id}`}</span>
              <span className="tnum shrink-0 text-right">
                <span className="font-mono text-ink">{qtd(i.quantidade, i.insumo?.unidade ?? 'un')}</span>
                {i.falta > 0 && <span className="ml-2 font-medium text-warn">falta {qtd(i.falta, i.insumo?.unidade ?? 'un')}</span>}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-muted">Nada: nenhuma peça deste pedido tem lista técnica.</p>
      )}
      {consumo.itens.length > 0 && <p className="mt-1 text-[12px] text-faint">{textoPerda(consumo)}</p>}
      {faltas.length > 0 && (
        <p className="mt-2 flex gap-2 rounded-md bg-warn-tint px-3 py-2 text-[13px] text-warn">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>
            Falta material para este pedido. Dá para começar mesmo assim: o saldo fica negativo e o insumo aparece no alerta de estoque.
          </span>
        </p>
      )}
      <Avisos avisos={consumo.avisos} />
    </div>
  )
}

/** Quadro "Material do estoque" na página do pedido */
export function MaterialEstoque({
  p, consumo, baixa, ehAdmin, onAviso,
}: {
  p: Pedido
  consumo: Consumo
  baixa: Baixa
  ehAdmin: boolean
  onAviso: (a: { tipo: 'ok' | 'erro'; texto: string }) => void
}) {
  const [ocupado, setOcupado] = useState(false)
  const ativa = baixa.ativa
  const ultima = baixa.baixas[0] ?? null
  const fora = p.estagio === 'cancelado' || !!p.excluido_em
  const podeBaixar = !ativa && !fora && p.estagio !== 'aguardando' && !consumo.semMedidas && consumo.itens.length > 0
  const saiu: Movimento[] = ativa
    ? baixa.movimentos
        .filter((m) => m.lote === ativa.lote && m.tipo === 'saida')
        .sort((a, b) => (a.insumos?.nome ?? '').localeCompare(b.insumos?.nome ?? '', 'pt-BR', { numeric: true }))
    : []

  async function darBaixa() {
    if (!window.confirm('Tirar do estoque o material deste pedido agora?')) return
    setOcupado(true)
    try {
      const r = await baixa.darBaixa(itensParaBaixa(consumo))
      onAviso({ tipo: 'ok', texto: r?.ja_tinha ? 'Esse pedido já tinha baixa de estoque.' : 'Pronto: o material saiu do estoque.' })
    } catch (e) {
      onAviso({ tipo: 'erro', texto: mensagemErro(e) })
    }
    setOcupado(false)
  }

  async function desfazer() {
    if (!window.confirm('Devolver ao estoque o material deste pedido? Use para corrigir: depois dá para dar a baixa de novo.')) return
    setOcupado(true)
    try {
      await baixa.desfazer()
      onAviso({ tipo: 'ok', texto: 'O material voltou para o estoque.' })
    } catch (e) {
      onAviso({ tipo: 'erro', texto: mensagemErro(e) })
    }
    setOcupado(false)
  }

  const situacao = consumo.semMedidas
    ? { tom: 'aco', texto: 'Este pedido não tem as medidas do orçamento, então a baixa não é automática. Se usar material, acerte o saldo em Estoque › Fazer contagem.' }
    : ativa
      ? { tom: 'ok', texto: `Saiu do estoque ${desde(ativa.feita_em)}${ativa.feita_por_nome ? `, por ${ativa.feita_por_nome}` : ''}.` }
      : fora
        ? {
            tom: 'aco',
            texto: ultima?.estornada_em
              ? `O material voltou para o estoque ${desde(ultima.estornada_em)} (${(ultima.motivo_estorno ?? '').toLowerCase()}).`
              : 'Nada saiu do estoque.',
          }
        : p.estagio === 'aguardando'
          ? { tom: 'aco', texto: 'Sai do estoque sozinho quando o pedido entrar em produção.' }
          : { tom: 'palha', texto: 'Este pedido está em produção sem baixa de estoque (começou antes da baixa automática, ou a baixa falhou).' }

  return (
    <Painel
      titulo="Material do estoque"
      acao={
        ehAdmin && ativa && !fora ? (
          <Button size="sm" variant="ghost" onClick={desfazer} disabled={ocupado} className="text-muted">
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            Desfazer baixa
          </Button>
        ) : ehAdmin && podeBaixar ? (
          <Button size="sm" onClick={darBaixa} disabled={ocupado}>
            {ocupado ? 'Dando baixa…' : 'Dar baixa agora'}
          </Button>
        ) : undefined
      }
      corpo="px-4 py-3"
    >
      <p
        className={cn(
          'rounded-md px-3 py-2 text-[13px]',
          situacao.tom === 'ok' && 'bg-ok-tint text-ok',
          situacao.tom === 'palha' && 'bg-palha-tint text-palha',
          situacao.tom === 'aco' && 'bg-aco-tint text-aco',
        )}
      >
        {situacao.texto}
      </p>

      {ativa ? (
        <ul className="mt-2 divide-y divide-hair text-[13px]">
          {saiu.map((m) => {
            const un = m.insumos?.unidade ?? 'un'
            return (
              <li key={m.id} className="flex items-baseline justify-between gap-3 py-1.5">
                <span className="min-w-0 truncate text-ink">{m.insumos?.nome}</span>
                <span className="tnum shrink-0 whitespace-nowrap text-right">
                  <span className="font-mono text-ink">−{qtd(Math.abs(m.quantidade), un)}</span>
                  <span className={cn('ml-2 text-[12px]', m.saldo_depois < 0 ? 'font-medium text-warn' : 'text-faint')}>
                    ficou {qtd(m.saldo_depois, un)}
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
      ) : (
        !fora &&
        !consumo.semMedidas &&
        consumo.itens.length > 0 && (
          <ul className="mt-2 divide-y divide-hair text-[13px]">
            {consumo.itens.map((i) => {
              const un = i.insumo?.unidade ?? 'un'
              const barras = emBarrasSeVale(i.quantidade, i.insumo)
              return (
                <li key={i.insumo_id} className="flex items-baseline justify-between gap-3 py-1.5">
                  <span className="min-w-0 truncate text-ink">
                    {i.insumo?.nome ?? `Insumo ${i.insumo_id}`}
                    {barras && <span className="ml-1.5 text-[12px] text-faint">{barras}</span>}
                  </span>
                  <span className="tnum shrink-0 whitespace-nowrap text-right">
                    <span className="font-mono text-ink">{qtd(i.quantidade, un)}</span>
                    <span className={cn('ml-2 text-[12px]', i.falta > 0 ? 'font-medium text-warn' : 'text-faint')}>
                      {i.falta > 0 ? `falta ${qtd(i.falta, un)}` : `tem ${qtd(i.insumo?.saldo ?? 0, un)}`}
                    </span>
                  </span>
                </li>
              )
            })}
          </ul>
        )
      )}
      {!ativa && !fora && consumo.itens.length > 0 && <p className="mt-1 text-[12px] text-faint">{textoPerda(consumo)}</p>}
      <Avisos avisos={consumo.avisos} />
    </Painel>
  )
}
