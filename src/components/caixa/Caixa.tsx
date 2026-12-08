import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, RotateCcw, Trash2 } from 'lucide-react'
import type { Lancamento, Pedido } from '@/lib/types'
import { dataCurta, hojeISO, primeiroDiaMes, somarMeses, tituloMes, ultimoDiaMes } from '@/lib/datas'
import { brl } from '@/lib/format'
import { irPara } from '@/lib/rota'
import { useCaixa } from '@/hooks/useCaixa'
import { mensagemErro } from '@/hooks/useAoVivo'
import { Button } from '@/components/ui/button'
import { Abas, Carregando, Erro, Pagina, Vazio } from '@/components/ui/page'
import { NovoLancamento } from './NovoLancamento'
import { Relatorio, Totais } from './Relatorio'
import { AReceberLista } from './AReceber'
import { Categorias } from './Categorias'
import { Previsto } from './Previsto'
import { usePrevisoes } from '@/hooks/usePrevisoes'
import { situacaoPrevisao } from '@/lib/previsao'
import { cn } from '@/lib/utils'

type Aba = 'lancamentos' | 'previsto' | 'relatorio' | 'receber' | 'categorias'

interface Props {
  pedidos: Pedido[]
  /** Inclui os excluídos: o lançamento de pedido excluído ainda mostra o número */
  todosPedidos?: Pedido[]
  /** "pagar-12" abre o lançamento já com o pedido 12; "previsto" abre a aba Previsto */
  acao: string | null
}

function Lancamentos({
  lancamentos,
  nomeCategoria,
  numeroPedido,
  excluir,
  restaurar,
}: {
  lancamentos: Lancamento[]
  nomeCategoria: (id: number) => string
  numeroPedido: (id: number | null) => string | null
  excluir: (id: number) => Promise<void>
  restaurar: (id: number) => Promise<void>
}) {
  const [filtro, setFiltro] = useState<'todos' | 'entrada' | 'saida'>('todos')
  const [verExcluidos, setVerExcluidos] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const ativos = lancamentos.filter((l) => !l.excluido_em)
  const excluidos = lancamentos.filter((l) => l.excluido_em)
  const lista = (verExcluidos ? lancamentos : ativos).filter((l) => filtro === 'todos' || l.tipo === filtro)

  async function apagar(l: Lancamento) {
    if (!window.confirm(`Excluir ${l.tipo === 'entrada' ? 'a entrada' : 'a saída'} de ${brl(l.valor)}? Fica registrado quem excluiu.`)) return
    try {
      await excluir(l.id)
    } catch (e) {
      setErro(mensagemErro(e))
    }
  }

  async function voltar(l: Lancamento) {
    setErro(null)
    try {
      await restaurar(l.id)
    } catch (e) {
      setErro(mensagemErro(e))
    }
  }

  return (
    <>
      {erro && <Erro>{erro}</Erro>}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-md bg-hair/60 p-1 text-[13px]">
          {(['todos', 'entrada', 'saida'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFiltro(f)}
              className={cn('rounded px-3 py-1', filtro === f ? 'bg-card font-medium text-ink shadow-sm' : 'text-muted')}
            >
              {f === 'todos' ? 'Todos' : f === 'entrada' ? 'Entradas' : 'Saídas'}
            </button>
          ))}
        </div>
        {excluidos.length > 0 && (
          <button onClick={() => setVerExcluidos((v) => !v)} className="text-[13px] text-muted hover:text-body">
            {verExcluidos ? 'Esconder excluídos' : `Mostrar excluídos (${excluidos.length})`}
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-hair bg-card">
        {!lista.length ? (
          <Vazio titulo="Nenhum lançamento neste mês">Use "Novo lançamento" para registrar uma entrada ou saída.</Vazio>
        ) : (
          <ul>
            {lista.map((l) => {
              const pedido = numeroPedido(l.pedido_id)
              return (
                <li key={l.id} className="flex items-center gap-3 border-b border-hair px-4 py-3 last:border-b-0">
                  <span className={cn('tnum w-11 shrink-0 text-[13px] text-muted', l.excluido_em && 'opacity-50')}>{dataCurta(l.data)}</span>
                  <span className={cn('min-w-0 flex-1', l.excluido_em && 'opacity-50')}>
                    <span className={cn('block truncate text-[14px] text-ink', l.excluido_em && 'line-through')}>
                      {l.descricao || nomeCategoria(l.categoria_id)}
                    </span>
                    <span className="block truncate text-[12px] text-muted">
                      {l.descricao ? nomeCategoria(l.categoria_id) : ''}
                      {pedido && (
                        <>
                          {l.descricao ? ', ' : ''}
                          <a href={`#/pedido/${l.pedido_id}`} className="text-indigo hover:underline">
                            pedido {pedido}
                          </a>
                        </>
                      )}
                      {l.excluido_em
                        ? `, excluído por ${l.excluido_por_nome ?? '?'}`
                        : l.criado_por_nome
                          ? `${l.descricao || pedido ? ', ' : ''}por ${l.criado_por_nome}`
                          : ''}
                    </span>
                  </span>
                  <span className={cn('tnum shrink-0 text-[15px] font-medium', l.tipo === 'entrada' ? 'text-ok' : 'text-warn', l.excluido_em && 'opacity-50')}>
                    {l.tipo === 'saida' ? '− ' : '+ '}
                    {brl(l.valor)}
                  </span>
                  {!l.excluido_em ? (
                    <button
                      onClick={() => apagar(l)}
                      className="shrink-0 rounded p-1.5 text-faint hover:bg-warn-tint hover:text-warn"
                      aria-label="Excluir lançamento"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  ) : (
                    <button
                      onClick={() => voltar(l)}
                      className="shrink-0 rounded p-1.5 text-muted hover:bg-indigo-tint hover:text-indigo"
                      aria-label="Restaurar lançamento"
                      title="Restaurar lançamento"
                    >
                      <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </>
  )
}

export function Caixa({ pedidos, todosPedidos, acao }: Props) {
  const hoje = hojeISO()
  const [aba, setAba] = useState<Aba>('lancamentos')
  const [mes, setMes] = useState(hoje.slice(0, 7))
  const [novo, setNovo] = useState<{ pedido: number | null } | null>(null)
  const caixa = useCaixa(primeiroDiaMes(mes), ultimoDiaMes(mes))
  const previsto = usePrevisoes()
  const atrasados = previsto.previsoes.filter((p) => situacaoPrevisao(p, hoje) === 'atrasada').length

  // Veio do botão "Lançar pagamento" do pedido, ou do aviso de atrasados no Início
  useEffect(() => {
    const m = acao?.match(/^pagar-(\d+)$/)
    if (m) {
      setNovo({ pedido: Number(m[1]) })
      irPara('caixa')
    } else if (acao === 'previsto') {
      setAba('previsto')
      irPara('caixa')
    }
  }, [acao])

  const nomes = useMemo(() => new Map(caixa.categorias.map((c) => [c.id, c.nome])), [caixa.categorias])
  const numeros = useMemo(() => new Map((todosPedidos ?? pedidos).map((p) => [p.id, p.numero])), [todosPedidos, pedidos])
  const ativos = caixa.lancamentos.filter((l) => !l.excluido_em)
  const entradas = ativos.filter((l) => l.tipo === 'entrada').reduce((s, l) => s + l.valor, 0)
  const saidas = ativos.filter((l) => l.tipo === 'saida').reduce((s, l) => s + l.valor, 0)
  const aReceber = caixa.aReceber.reduce((s, r) => s + r.saldo, 0)

  return (
    <Pagina
      titulo="Caixa"
      subtitulo="Entradas, saídas e o que está previsto para entrar e sair. Só administradores veem esta tela."
      acoes={
        <Button size="sm" onClick={() => setNovo({ pedido: null })}>
          <Plus className="h-4 w-4" strokeWidth={2} />
          Novo lançamento
        </Button>
      }
    >
      <Abas
        className="mb-4"
        atual={aba}
        onTrocar={setAba}
        abas={[
          { id: 'lancamentos', nome: 'Lançamentos' },
          { id: 'previsto', nome: 'Previsto', qtd: atrasados },
          { id: 'relatorio', nome: 'Relatório' },
          { id: 'receber', nome: 'A receber', qtd: caixa.aReceber.filter((r) => r.saldo > 0).length },
          { id: 'categorias', nome: 'Categorias' },
        ]}
      />

      {caixa.erro && <Erro>{caixa.erro}</Erro>}
      {caixa.carregando ? (
        <Carregando />
      ) : (
        <>
          {aba === 'lancamentos' && (
            <>
              <div className="mb-3 flex items-center gap-1">
                <Button variant="outline" size="icon" onClick={() => setMes(somarMeses(mes, -1))} aria-label="Mês anterior">
                  <ChevronLeft className="h-4 w-4" strokeWidth={2} />
                </Button>
                <span className="w-44 text-center text-[15px] font-medium text-ink">{tituloMes(mes)}</span>
                <Button variant="outline" size="icon" onClick={() => setMes(somarMeses(mes, 1))} aria-label="Próximo mês">
                  <ChevronRight className="h-4 w-4" strokeWidth={2} />
                </Button>
                {mes !== hoje.slice(0, 7) && (
                  <Button variant="ghost" size="sm" onClick={() => setMes(hoje.slice(0, 7))}>
                    Este mês
                  </Button>
                )}
              </div>
              <Totais entradas={entradas} saidas={saidas} rotuloSaldo="Saldo do mês" />
              <p className="mb-4 mt-2 text-[13px] text-muted">
                A receber dos pedidos em aberto: <span className="tnum font-medium text-ink">{brl(aReceber)}</span>
              </p>
              <Lancamentos
                lancamentos={caixa.lancamentos}
                nomeCategoria={(id) => nomes.get(id) ?? 'Sem categoria'}
                numeroPedido={(id) => (id ? numeros.get(id) ?? null : null)}
                excluir={caixa.excluir}
                restaurar={caixa.restaurar}
              />
            </>
          )}
          {aba === 'previsto' && <Previsto dados={previsto} categorias={caixa.categorias} />}
          {aba === 'relatorio' && <Relatorio pedidos={pedidos} />}
          {aba === 'receber' && <AReceberLista itens={caixa.aReceber} onLancar={(id) => setNovo({ pedido: id })} />}
          {aba === 'categorias' && <Categorias categorias={caixa.categorias} salvar={caixa.salvarCategoria} />}
        </>
      )}

      <NovoLancamento
        aberto={!!novo}
        onFechar={() => setNovo(null)}
        categorias={caixa.categorias}
        pedidos={pedidos}
        aReceber={caixa.aReceber}
        pedidoInicial={novo?.pedido ?? null}
        lancar={caixa.lancar}
      />
    </Pagina>
  )
}
