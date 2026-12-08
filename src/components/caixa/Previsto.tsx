import { useMemo, useState } from 'react'
import { CalendarClock, Pencil, Plus, Repeat, Undo2 } from 'lucide-react'
import type { Categoria, ContaFixa, Previsao } from '@/lib/types'
import type { DadosContaFixa, DadosPrevisao, Previsoes } from '@/hooks/usePrevisoes'
import { SITUACOES_PREVISAO, quandoVence, situacaoPrevisao } from '@/lib/previsao'
import { dataBR, diaSemana, hojeISO, somarDias, somarMeses, tituloMes } from '@/lib/datas'
import { brl } from '@/lib/format'
import { mensagemErro } from '@/hooks/useAoVivo'
import { Button } from '@/components/ui/button'
import { Card, Stat } from '@/components/ui/card'
import { Entrada, Escolha, Rotulo, lerValor } from '@/components/ui/campo'
import { Modal } from '@/components/ui/modal'
import { Carregando, Erro, Painel, Vazio } from '@/components/ui/page'
import { Selo } from '@/components/ui/selo'
import { cn } from '@/lib/utils'

type Periodo = 'proximos' | 'este_mes' | 'proximo_mes' | 'aberto'
type Tipo = 'tudo' | 'entrada' | 'saida'

const txt = (v: number) => (Number.isFinite(v) ? v.toFixed(2).replace('.', ',') : '')

/** Marcar como pago: data e valor que entraram/saíram de verdade */
export function PagarPrevisao({ p, onFechar, onPagar }: { p: Previsao; onFechar: () => void; onPagar: (data: string, valor: number) => Promise<void> }) {
  const [data, setData] = useState(hojeISO())
  const [valor, setValor] = useState(txt(p.em_aberto))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const n = lerValor(valor)

  async function salvar() {
    if (!(n > 0)) return setErro('Informe o valor pago.')
    if (!data) return setErro('Informe a data.')
    setSalvando(true)
    setErro(null)
    try {
      await onPagar(data, Math.round(n * 100) / 100)
      onFechar()
    } catch (e) {
      setErro(mensagemErro(e))
      setSalvando(false)
    }
  }

  return (
    <Modal
      aberto
      titulo={p.tipo === 'entrada' ? 'Marcar como recebido' : 'Marcar como pago'}
      onFechar={onFechar}
      rodape={
        <>
          <Button variant="outline" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button variant="approve" onClick={salvar} disabled={salvando}>
            {salvando ? 'Salvando…' : p.tipo === 'entrada' ? 'Recebido' : 'Pago'}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[14px] text-body">
        <span className="font-medium text-ink">{p.descricao}</span>
        {p.nome_cliente && <span className="text-muted"> · {p.nome_cliente}</span>}
        <span className="block text-[13px] text-muted">
          Previsto {brl(p.valor)}
          {p.em_aberto < p.valor && `, falta ${brl(p.em_aberto)}`}
          {p.vencimento && ` para ${dataBR(p.vencimento)}`}
        </span>
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Rotulo htmlFor="pg-data">Data do pagamento</Rotulo>
          <Entrada id="pg-data" type="date" value={data} onChange={(e) => setData(e.target.value)} />
        </div>
        <div>
          <Rotulo htmlFor="pg-valor">Valor (R$)</Rotulo>
          <Entrada id="pg-valor" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} className="text-right" />
        </div>
      </div>
      <p className="mt-3 text-[12px] text-faint">
        {p.pedido_id
          ? `Entra no caixa como pagamento do pedido ${p.pedido_numero}. Se for menos que o previsto, o resto continua em aberto.`
          : 'Entra no caixa como lançamento, na categoria ' + p.categoria + '.'}
      </p>
      {erro && <p className="mt-3 text-[13px] text-warn">{erro}</p>}
    </Modal>
  )
}

/** Nova previsão ou conta fixa, e edição das duas */
function FormPrevisao({
  inicial,
  conta,
  fixa,
  categorias,
  onFechar,
  onSalvarPrevisao,
  onSalvarConta,
}: {
  inicial?: Previsao | null
  conta?: ContaFixa | null
  /** Abrir já como conta fixa */
  fixa?: boolean
  categorias: Categoria[]
  onFechar: () => void
  onSalvarPrevisao: (d: DadosPrevisao) => Promise<void>
  onSalvarConta: (d: DadosContaFixa) => Promise<void>
}) {
  const doPedido = !!inicial?.pedido_id
  const [tipo, setTipo] = useState<'entrada' | 'saida'>(conta?.tipo ?? inicial?.tipo ?? 'saida')
  const [descricao, setDescricao] = useState(conta?.descricao ?? inicial?.descricao ?? '')
  const [valor, setValor] = useState(conta ? txt(conta.valor) : inicial ? txt(inicial.valor) : '')
  const [data, setData] = useState(inicial?.vencimento ?? hojeISO())
  const [dia, setDia] = useState(conta ? String(conta.dia) : '')
  const [repete, setRepete] = useState(!!conta || !!fixa)
  const doTipo = categorias.filter((c) => c.tipo === tipo && c.ativa)
  const [categoria, setCategoria] = useState(String(conta?.categoria_id ?? inicial?.categoria_id ?? ''))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const catValida = doTipo.some((c) => String(c.id) === categoria)

  async function salvar() {
    setErro(null)
    const n = lerValor(valor)
    if (!descricao.trim()) return setErro('Escreva a descrição.')
    if (!doPedido && !(n > 0)) return setErro('Informe o valor.')
    if (!doPedido && !catValida) return setErro('Escolha a categoria.')
    setSalvando(true)
    try {
      if (repete) {
        const d = conta ? lerValor(dia) : Number(data.slice(8, 10))
        if (!(d >= 1 && d <= 31)) throw new Error('O dia do vencimento vai de 1 a 31.')
        await onSalvarConta({ id: conta?.id, tipo, descricao: descricao.trim(), valor: n, dia: d, categoria: Number(categoria), inicio: conta ? undefined : data })
      } else {
        if (!data) throw new Error('Informe a data.')
        await onSalvarPrevisao({ id: inicial?.id, tipo, descricao: descricao.trim(), valor: doPedido ? inicial!.valor : n, vencimento: data, categoria: Number(categoria) || inicial!.categoria_id })
      }
      onFechar()
    } catch (e) {
      setErro(mensagemErro(e))
      setSalvando(false)
    }
  }

  const titulo = conta ? 'Editar conta fixa' : inicial ? (doPedido ? 'Mudar data do recebimento' : 'Editar previsão') : fixa ? 'Nova conta fixa' : 'Nova previsão'

  return (
    <Modal
      aberto
      titulo={titulo}
      onFechar={onFechar}
      rodape={
        <>
          <Button variant="outline" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!doPedido && (
          <div className="flex gap-1 rounded-md bg-hair/60 p-1 text-[13px]">
            {([
              ['saida', 'Vai sair (pagar)'],
              ['entrada', 'Vai entrar (receber)'],
            ] as const).map(([id, nome]) => (
              <button
                key={id}
                onClick={() => {
                  setTipo(id)
                  setCategoria('')
                }}
                className={cn('flex-1 rounded px-3 py-1.5', tipo === id ? 'bg-card font-medium text-ink shadow-sm' : 'text-muted')}
              >
                {nome}
              </button>
            ))}
          </div>
        )}
        <div>
          <Rotulo htmlFor="pv-desc">Descrição</Rotulo>
          <Entrada id="pv-desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder={tipo === 'saida' ? 'Ex.: Aluguel da oficina, boleto do fornecedor' : 'Ex.: Venda de sucata'} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {!doPedido && (
            <div>
              <Rotulo htmlFor="pv-valor">Valor (R$)</Rotulo>
              <Entrada id="pv-valor" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} className="text-right" />
            </div>
          )}
          {conta ? (
            <div>
              <Rotulo htmlFor="pv-dia">Vence todo dia</Rotulo>
              <Entrada id="pv-dia" inputMode="numeric" value={dia} onChange={(e) => setDia(e.target.value)} className="text-right" />
            </div>
          ) : (
            <div>
              <Rotulo htmlFor="pv-data">{repete ? 'Primeiro vencimento' : 'Data'}</Rotulo>
              <Entrada id="pv-data" type="date" value={data} onChange={(e) => setData(e.target.value)} />
            </div>
          )}
        </div>
        {!doPedido && (
          <div>
            <Rotulo htmlFor="pv-cat">Categoria</Rotulo>
            <Escolha id="pv-cat" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
              <option value="">Escolha…</option>
              {doTipo.map((c) => (
                <option key={c.id} value={c.id}>{c.nome}</option>
              ))}
            </Escolha>
          </div>
        )}
        {!inicial && !conta && (
          <label className="flex items-start gap-2.5 text-[14px] text-body">
            <input type="checkbox" checked={repete} onChange={(e) => setRepete(e.target.checked)} className="mt-0.5 h-4 w-4 accent-indigo" />
            <span>
              Repete todo mês
              <span className="block text-[12px] text-faint">Vira conta fixa: o sistema cria a previsão de cada mês sozinho, no mesmo dia.</span>
            </span>
          </label>
        )}
        {conta && <p className="text-[12px] text-faint">A mudança vale para os meses ainda não pagos, deste em diante.</p>}
        {doPedido && <p className="text-[12px] text-faint">O valor acompanha o valor do pedido. Aqui muda só a data e a descrição.</p>}
        {erro && <p className="text-[13px] text-warn">{erro}</p>}
      </div>
    </Modal>
  )
}

function Linha({
  p,
  hoje,
  onPagar,
  onDesfazer,
  onEditar,
  onCancelar,
}: {
  p: Previsao
  hoje: string
  onPagar: () => void
  onDesfazer: () => void
  onEditar: () => void
  onCancelar: () => void
}) {
  const s = situacaoPrevisao(p, hoje)
  const info = SITUACOES_PREVISAO[s]
  const paga = s === 'paga'
  const real = p.id > 0
  return (
    <li className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-hair px-4 py-3 last:border-b-0', paga && 'bg-paper/40')}>
      <span className="min-w-0 flex-1 basis-56">
        <span className="flex flex-wrap items-center gap-2">
          <Selo tom={info.tom}>{info.nome}</Selo>
          <span className={cn('text-[14px]', paga ? 'text-muted' : 'text-ink')}>{p.descricao}</span>
          {p.conta_fixa_id && <Repeat className="h-3.5 w-3.5 text-faint" strokeWidth={1.75} aria-label="Conta fixa" />}
        </span>
        <span className="mt-0.5 block text-[12px] text-muted">
          {p.pedido_id ? (
            <a href={`#/pedido/${p.pedido_id}`} className="text-indigo hover:underline">
              {p.nome_cliente || `Pedido ${p.pedido_numero}`}
            </a>
          ) : (
            p.categoria
          )}
          {' · '}
          {paga
            ? p.pago_em ? `pago em ${dataBR(p.pago_em)}` : 'pago'
            : p.vencimento ? `vence ${quandoVence(p.vencimento, hoje)}` : 'sem data combinada'}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className={cn('tnum block text-[15px] font-medium', paga ? 'text-muted line-through decoration-hair' : p.tipo === 'entrada' ? 'text-ok' : 'text-warn')}>
          {p.tipo === 'entrada' ? '+' : '−'} {brl(paga ? p.valor : p.em_aberto)}
        </span>
        {!paga && p.em_aberto < p.valor - 0.004 && <span className="tnum block text-[12px] text-faint">de {brl(p.valor)}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-1">
        {!paga && (
          <Button size="sm" variant="outline" className="h-8 border-ok/40 text-ok hover:bg-ok-tint" onClick={onPagar}>
            {p.tipo === 'entrada' ? 'Recebido' : 'Pago'}
          </Button>
        )}
        {paga && !p.pedido_id && real && (
          <button onClick={onDesfazer} className="inline-flex items-center gap-1 rounded px-2 py-1 text-[12px] text-muted hover:bg-paper hover:text-body">
            <Undo2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            Desfazer
          </button>
        )}
        {real && !paga && (
          <button onClick={onEditar} className="rounded p-1.5 text-faint hover:bg-paper hover:text-body" aria-label={`Editar ${p.descricao}`}>
            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        )}
        {real && !paga && !p.pedido_id && (
          <button onClick={onCancelar} className="rounded px-2 py-1 text-[12px] text-faint hover:bg-warn-tint hover:text-warn">
            {p.conta_fixa_id ? 'Pular mês' : 'Cancelar'}
          </button>
        )}
      </span>
    </li>
  )
}

/**
 * Aba Previsto do Caixa: o que vai entrar e sair, com data, e o que já foi pago.
 * Recebimento de pedido fica pago sozinho conforme os pagamentos do pedido.
 */
export function Previsto({ dados, categorias }: { dados: Previsoes; categorias: Categoria[] }) {
  const hoje = hojeISO()
  const mes = hoje.slice(0, 7)
  const [periodo, setPeriodo] = useState<Periodo>('proximos')
  const [tipo, setTipo] = useState<Tipo>('tudo')
  const [pagar, setPagar] = useState<Previsao | null>(null)
  const [form, setForm] = useState<{ previsao?: Previsao | null; conta?: ContaFixa | null; fixa?: boolean } | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  const { previsoes, contas } = dados
  const nomeCategoria = useMemo(() => new Map(categorias.map((c) => [c.id, c.nome])), [categorias])

  const lista = useMemo(() => {
    const prox = somarDias(hoje, 30)
    const mesQueVem = somarMeses(mes, 1)
    return previsoes
      .filter((p) => tipo === 'tudo' || p.tipo === tipo)
      .filter((p) => {
        const aberta = p.em_aberto > 0.004
        const v = p.vencimento
        switch (periodo) {
          case 'proximos':
            return (aberta && (!v || v <= prox)) || (!aberta && !!v && v >= somarDias(hoje, -7) && v <= prox)
          case 'este_mes':
            return (!!v && v.slice(0, 7) === mes) || (aberta && !v)
          case 'proximo_mes':
            return !!v && v.slice(0, 7) === mesQueVem
          default:
            return aberta
        }
      })
  }, [previsoes, tipo, periodo, hoje, mes])

  // Totais do que está em aberto na lista
  const abertas = lista.filter((p) => p.em_aberto > 0.004)
  const receber = abertas.filter((p) => p.tipo === 'entrada').reduce((s, p) => s + p.em_aberto, 0)
  const pagarT = abertas.filter((p) => p.tipo === 'saida').reduce((s, p) => s + p.em_aberto, 0)
  const atrasadas = previsoes.filter((p) => situacaoPrevisao(p, hoje) === 'atrasada')
  const atrasadoReceber = atrasadas.filter((p) => p.tipo === 'entrada').reduce((s, p) => s + p.em_aberto, 0)
  const atrasadoPagar = atrasadas.filter((p) => p.tipo === 'saida').reduce((s, p) => s + p.em_aberto, 0)

  // Grupos: atrasados primeiro, depois por dia, sem data no fim
  const grupos = useMemo(() => {
    const g = new Map<string, Previsao[]>()
    for (const p of lista) {
      const s = situacaoPrevisao(p, hoje)
      const chave = s === 'atrasada' ? '0-atrasado' : p.vencimento ? `1-${p.vencimento}` : '2-sem-data'
      g.set(chave, [...(g.get(chave) ?? []), p])
    }
    return [...g.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [lista, hoje])

  async function rodar(f: () => Promise<void>) {
    setErro(null)
    try {
      await f()
    } catch (e) {
      setErro(mensagemErro(e))
    }
  }

  const PERIODOS: [Periodo, string][] = [
    ['proximos', 'Próximos 30 dias'],
    ['este_mes', tituloMes(mes)],
    ['proximo_mes', tituloMes(somarMeses(mes, 1))],
    ['aberto', 'Tudo em aberto'],
  ]

  if (dados.carregando) return <Carregando />

  return (
    <>
      {(dados.erro || erro) && <Erro>{dados.erro || erro}</Erro>}

      {atrasadas.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-warn/30 bg-warn-tint px-4 py-3 text-[14px] text-warn">
          <CalendarClock className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span className="min-w-0 flex-1">
            <span className="font-medium">{atrasadas.length === 1 ? '1 pagamento atrasado' : `${atrasadas.length} pagamentos atrasados`}</span>
            {' '}(previsto e ainda não marcado como pago). Se já foi pago, é só marcar.
          </span>
        </div>
      )}

      <Card className="mb-4 grid grid-cols-2 sm:grid-cols-4 [&>*:nth-child(-n+2)]:border-b [&>*:nth-child(2)]:border-r-0 sm:[&>*]:!border-b-0 sm:[&>*:nth-child(2)]:border-r">
        <Stat label="A receber" value={brl(receber)} />
        <Stat label="A pagar" value={brl(pagarT)} />
        <Stat label="Saldo previsto" value={brl(receber - pagarT)} strong />
        <div className="min-w-0 px-3 py-3 sm:px-4">
          <div className="text-[12px] text-faint">Atrasado</div>
          {atrasadas.length ? (
            <div className="tnum mt-0.5 space-y-0.5 text-[13px] leading-tight">
              {atrasadoReceber > 0 && <div className="whitespace-nowrap text-ok">+ {brl(atrasadoReceber)} a receber</div>}
              {atrasadoPagar > 0 && <div className="whitespace-nowrap text-warn">− {brl(atrasadoPagar)} a pagar</div>}
            </div>
          ) : (
            <div className="mt-0.5 text-[15px] font-medium text-ink">—</div>
          )}
        </div>
      </Card>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-md bg-hair/60 p-1 text-[13px]">
          {([
            ['tudo', 'Tudo'],
            ['entrada', 'A receber'],
            ['saida', 'A pagar'],
          ] as const).map(([id, nome]) => (
            <button key={id} onClick={() => setTipo(id)} className={cn('rounded px-3 py-1', tipo === id ? 'bg-card font-medium text-ink shadow-sm' : 'text-muted')}>
              {nome}
            </button>
          ))}
        </div>
        <Escolha value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)} className="h-9 w-auto" aria-label="Período">
          {PERIODOS.map(([id, nome]) => (
            <option key={id} value={id}>{nome}</option>
          ))}
        </Escolha>
        <Button size="sm" className="ml-auto" onClick={() => setForm({})}>
          <Plus className="h-4 w-4" strokeWidth={2} />
          Nova previsão
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border border-hair bg-card">
        {!lista.length ? (
          <Vazio titulo="Nada previsto aqui">
            Pedido fechado vira recebimento previsto sozinho. Contas do mês (aluguel, salários) entram em "Nova previsão", marcando "Repete todo mês".
          </Vazio>
        ) : (
          grupos.map(([chave, itens]) => (
            <section key={chave}>
              <h3
                className={cn(
                  'border-b border-hair bg-paper/70 px-4 py-1.5 text-[12px] font-medium',
                  chave === '0-atrasado' ? 'text-warn' : 'text-muted',
                )}
              >
                {chave === '0-atrasado'
                  ? 'Atrasados'
                  : chave === '2-sem-data'
                    ? 'Sem data combinada'
                    : `${diaSemana(chave.slice(2))}, ${dataBR(chave.slice(2))}${chave.slice(2) === hoje ? ' · hoje' : ''}`}
              </h3>
              <ul>
                {itens.map((p) => (
                  <Linha
                    key={p.id}
                    p={p}
                    hoje={hoje}
                    onPagar={() => setPagar(p)}
                    onDesfazer={() => window.confirm('Desfazer o pagamento? O lançamento sai do caixa.') && rodar(() => dados.desfazer(p.id))}
                    onEditar={() => setForm({ previsao: p })}
                    onCancelar={() =>
                      window.confirm(p.conta_fixa_id ? `Pular "${p.descricao}" de ${dataBR(p.vencimento)}? Os outros meses continuam.` : `Cancelar "${p.descricao}"?`) &&
                      rodar(() => dados.cancelarPrevisao(p.id))
                    }
                  />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>

      <Painel
        className="mt-6"
        titulo="Contas fixas"
        acao={
          <button onClick={() => setForm({ fixa: true })} className="text-[13px] text-indigo hover:underline">
            Nova conta fixa
          </button>
        }
      >
        {contas.length ? (
          <ul>
            {contas.map((c) => (
              <li key={c.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-hair px-4 py-2.5 last:border-b-0', !c.ativa && 'opacity-55')}>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] text-ink">{c.descricao}</span>
                  <span className="block text-[12px] text-muted">
                    {nomeCategoria.get(c.categoria_id) ?? ''} · todo dia {c.dia}
                    {!c.ativa && ' · parada'}
                  </span>
                </span>
                <span className={cn('tnum text-[14px] font-medium', c.tipo === 'entrada' ? 'text-ok' : 'text-warn')}>
                  {c.tipo === 'entrada' ? '+' : '−'} {brl(c.valor)}
                </span>
                <button onClick={() => setForm({ conta: c })} className="rounded p-1.5 text-faint hover:bg-paper hover:text-body" aria-label={`Editar ${c.descricao}`}>
                  <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
                {c.ativa && (
                  <button
                    onClick={() => window.confirm(`Parar "${c.descricao}"? Os próximos meses saem da previsão. O que já foi pago continua no caixa.`) && rodar(() => dados.desativarConta(c.id))}
                    className="rounded px-2 py-1 text-[12px] text-faint hover:bg-warn-tint hover:text-warn"
                  >
                    Parar
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-3 text-[13px] text-muted">
            Nenhuma ainda. Aluguel, salários, internet: cadastre uma vez e o sistema prevê todo mês.
          </p>
        )}
      </Painel>

      {pagar && <PagarPrevisao p={pagar} onFechar={() => setPagar(null)} onPagar={(data, valor) => dados.pagar(pagar.id, data, valor)} />}
      {form && (
        <FormPrevisao
          inicial={form.previsao}
          conta={form.conta}
          fixa={form.fixa}
          categorias={categorias}
          onFechar={() => setForm(null)}
          onSalvarPrevisao={dados.salvarPrevisao}
          onSalvarConta={dados.salvarConta}
        />
      )}
    </>
  )
}
