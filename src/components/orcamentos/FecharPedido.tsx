import { useEffect, useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { OrcamentoParaFechar, Recebimento } from '@/lib/types'
import { brl, telefoneBonito } from '@/lib/format'
import { dataBR, hojeISO, somarDias } from '@/lib/datas'
import { fecharPedido } from '@/hooks/usePrevisoes'
import { mensagemErro } from '@/hooks/useAoVivo'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Entrada, Rotulo, lerValor } from '@/components/ui/campo'
import { cn } from '@/lib/utils'

type Condicao = 'avista' | 'sinal' | 'parcelado'

const centavos = (v: number) => Math.round(v * 100) / 100
const txt = (v: number) => (Number.isFinite(v) ? v.toFixed(2).replace('.', ',') : '')

/** Mesma data N meses depois (31/01 + 1 mês = 28/02) */
function somarMesesData(data: string, n: number) {
  const [a, m, d] = data.split('-').map(Number)
  const alvo = new Date(Date.UTC(a, m - 1 + n, 1))
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate()
  alvo.setUTCDate(Math.min(d, ultimo))
  return alvo.toISOString().slice(0, 10)
}

/** Divide o valor em partes, jogando os centavos que sobram na última */
function dividir(total: number, partes: number[]): number[] {
  const soma = partes.reduce((s, p) => s + p, 0) || 1
  const valores = partes.map((p) => centavos((total * p) / soma))
  const dif = centavos(total - valores.reduce((s, v) => s + v, 0))
  valores[valores.length - 1] = centavos(valores[valores.length - 1] + dif)
  return valores
}

interface Linha {
  descricao: string
  valor: string
  vencimento: string
}

function gerar(cond: Condicao, total: number, sinalPct: number, dataSinal: string, dataSaldo: string, parcelas: number, primeira: string): Linha[] {
  if (!Number.isFinite(total) || total <= 0) return []
  if (cond === 'avista') return [{ descricao: 'Pagamento à vista', valor: txt(total), vencimento: dataSinal }]
  if (cond === 'sinal') {
    const pct = Math.min(Math.max(sinalPct, 1), 99)
    const [s, r] = dividir(total, [pct, 100 - pct])
    return [
      { descricao: 'Sinal', valor: txt(s), vencimento: dataSinal },
      { descricao: 'Saldo', valor: txt(r), vencimento: dataSaldo },
    ]
  }
  const n = Math.min(Math.max(Math.round(parcelas), 2), 12)
  return dividir(total, Array(n).fill(1)).map((v, i) => ({
    descricao: `Parcela ${i + 1} de ${n}`,
    valor: txt(v),
    vencimento: somarMesesData(primeira, i),
  }))
}

/**
 * Pedido fechado: o orçamento vira pedido na Produção, sem lançar pagamento,
 * e o que o cliente combinou de pagar vira previsão no Caixa.
 */
export function FecharPedido({
  orcamento: o,
  onFechar,
  onFeito,
}: {
  orcamento: OrcamentoParaFechar
  onFechar: () => void
  onFeito: (r: { pedido: number; numero: string }) => void
}) {
  const hoje = hojeISO()
  const total = Number(o.resumo?.total) || 0
  const pix = Number(o.resumo?.a_vista_pix) || 0
  const [valor, setValor] = useState(txt(total))
  const [cond, setCond] = useState<Condicao>('sinal')
  const [sinalPct, setSinalPct] = useState('50')
  const [dataSinal, setDataSinal] = useState(hoje)
  const [entrega, setEntrega] = useState('')
  const [dataSaldo, setDataSaldo] = useState(somarDias(hoje, 15))
  const [parcelas, setParcelas] = useState('3')
  const [primeira, setPrimeira] = useState(hoje)
  const [linhas, setLinhas] = useState<Linha[]>([])
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const nValor = valor.trim() ? lerValor(valor) : NaN

  // Saldo vence na entrega, quando ela é informada
  useEffect(() => {
    if (entrega) setDataSaldo(entrega)
  }, [entrega])

  // Refaz a lista quando muda a condição; depois dá para ajustar linha a linha
  useEffect(() => {
    setLinhas(gerar(cond, nValor, lerValor(sinalPct), dataSinal, dataSaldo, lerValor(parcelas), primeira))
  }, [cond, nValor, sinalPct, dataSinal, dataSaldo, parcelas, primeira])

  const soma = useMemo(() => centavos(linhas.reduce((s, l) => s + (lerValor(l.valor) || 0), 0)), [linhas])
  const bate = Number.isFinite(nValor) && Math.abs(soma - nValor) < 0.01
  const mudar = (i: number, d: Partial<Linha>) => setLinhas((ls) => ls.map((l, k) => (k === i ? { ...l, ...d } : l)))

  async function salvar() {
    setErro(null)
    if (!Number.isFinite(nValor) || nValor <= 0) return setErro('Informe o valor fechado com o cliente.')
    if (!linhas.length) return setErro('Coloque pelo menos um recebimento.')
    for (const l of linhas) {
      if (!(lerValor(l.valor) > 0)) return setErro('Cada recebimento precisa de um valor maior que zero.')
      if (!l.vencimento) return setErro('Cada recebimento precisa de uma data.')
    }
    if (!bate) return setErro(`Os recebimentos somam ${brl(soma)}, mas o pedido fechou em ${brl(nValor)}.`)
    setSalvando(true)
    try {
      const recebimentos: Recebimento[] = linhas.map((l) => ({
        descricao: l.descricao.trim(),
        valor: centavos(lerValor(l.valor)),
        vencimento: l.vencimento,
      }))
      const r = await fecharPedido(o.id, centavos(nValor), recebimentos, entrega || null)
      onFeito(r)
    } catch (e) {
      setErro(mensagemErro(e))
      setSalvando(false)
    }
  }

  return (
    <Modal
      aberto
      titulo="Pedido fechado"
      onFechar={onFechar}
      largura="sm:max-w-xl"
      rodape={
        <>
          <Button variant="outline" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button variant="approve" onClick={salvar} disabled={salvando}>
            {salvando ? 'Fechando…' : 'Fechar e mandar para a produção'}
          </Button>
        </>
      }
    >
      <div className="mb-4 rounded-lg bg-paper px-4 py-3 text-[14px]">
        <p className="font-medium text-ink">
          {o.nome_cliente || 'Sem nome'}
          {o.numero_proposta && <span className="font-normal text-muted"> · proposta {o.numero_proposta}</span>}
        </p>
        <p className="text-[13px] text-muted">
          {telefoneBonito(o.telefone)}
          {total > 0 && <> · total {brl(total)}{pix > 0 && <>, Pix à vista {brl(pix)}</>}</>}
        </p>
        {(o.abertos ?? 0) > 1 && (
          <p className="mt-1 text-[12px] text-palha">
            Este cliente tem {o.abertos} orçamentos enviados. Este é o mais recente; para fechar outro, use a lista de Orçamentos.
          </p>
        )}
      </div>

      <div className="space-y-4">
        <div>
          <Rotulo htmlFor="fp-valor">Valor fechado (R$)</Rotulo>
          <div className="flex flex-wrap items-center gap-2">
            <Entrada id="fp-valor" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} className="w-36 text-right" />
            {total > 0 && (
              <button onClick={() => setValor(txt(total))} className={cn('rounded-full border px-3 py-1 text-[13px]', Math.abs(nValor - total) < 0.01 ? 'border-grafite bg-grafite text-white' : 'border-hair text-body hover:bg-paper')}>
                Total {brl(total)}
              </button>
            )}
            {pix > 0 && (
              <button onClick={() => setValor(txt(pix))} className={cn('rounded-full border px-3 py-1 text-[13px]', Math.abs(nValor - pix) < 0.01 ? 'border-grafite bg-grafite text-white' : 'border-hair text-body hover:bg-paper')}>
                Pix {brl(pix)}
              </button>
            )}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-[13px] font-medium text-body">Como o cliente vai pagar</p>
          <div className="flex gap-1 rounded-md bg-hair/60 p-1 text-[13px]">
            {([
              ['avista', 'À vista'],
              ['sinal', 'Sinal + saldo'],
              ['parcelado', 'Parcelado'],
            ] as const).map(([id, nome]) => (
              <button key={id} onClick={() => setCond(id)} className={cn('flex-1 rounded px-3 py-1.5', cond === id ? 'bg-card font-medium text-ink shadow-sm' : 'text-muted')}>
                {nome}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {cond === 'avista' && (
            <div>
              <Rotulo htmlFor="fp-d1">Data do pagamento</Rotulo>
              <Entrada id="fp-d1" type="date" value={dataSinal} onChange={(e) => setDataSinal(e.target.value)} />
            </div>
          )}
          {cond === 'sinal' && (
            <>
              <div>
                <Rotulo htmlFor="fp-pct">Sinal (%)</Rotulo>
                <Entrada id="fp-pct" inputMode="numeric" value={sinalPct} onChange={(e) => setSinalPct(e.target.value)} className="text-right" />
              </div>
              <div>
                <Rotulo htmlFor="fp-d1">Data do sinal</Rotulo>
                <Entrada id="fp-d1" type="date" value={dataSinal} onChange={(e) => setDataSinal(e.target.value)} />
              </div>
              <div>
                <Rotulo htmlFor="fp-d2">Data do saldo</Rotulo>
                <Entrada id="fp-d2" type="date" value={dataSaldo} onChange={(e) => setDataSaldo(e.target.value)} />
              </div>
            </>
          )}
          {cond === 'parcelado' && (
            <>
              <div>
                <Rotulo htmlFor="fp-n">Parcelas</Rotulo>
                <Entrada id="fp-n" inputMode="numeric" value={parcelas} onChange={(e) => setParcelas(e.target.value)} className="text-right" />
              </div>
              <div>
                <Rotulo htmlFor="fp-d1">Primeira parcela</Rotulo>
                <Entrada id="fp-d1" type="date" value={primeira} onChange={(e) => setPrimeira(e.target.value)} />
              </div>
              <p className="self-end pb-2 text-[12px] text-faint">As outras, no mesmo dia dos meses seguintes.</p>
            </>
          )}
        </div>

        <div>
          <p className="mb-1.5 flex items-baseline justify-between text-[13px]">
            <span className="font-medium text-body">Recebimentos previstos</span>
            <span className={cn('tnum', bate ? 'text-muted' : 'font-medium text-warn')}>
              soma {brl(soma)}
              {!bate && Number.isFinite(nValor) && ` de ${brl(nValor)}`}
            </span>
          </p>
          <ul className="divide-y divide-hair rounded-md border border-hair">
            {linhas.map((l, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <Entrada value={l.descricao} onChange={(e) => mudar(i, { descricao: e.target.value })} className="h-8 min-w-0 flex-1 basis-32" aria-label="Descrição do recebimento" />
                <Entrada type="date" value={l.vencimento} onChange={(e) => mudar(i, { vencimento: e.target.value })} className="h-8 w-[150px]" aria-label="Data" />
                <Entrada inputMode="decimal" value={l.valor} onChange={(e) => mudar(i, { valor: e.target.value })} className="h-8 w-28 text-right" aria-label="Valor" />
                {linhas.length > 1 && (
                  <button onClick={() => setLinhas((ls) => ls.filter((_, k) => k !== i))} className="rounded p-1 text-faint hover:bg-paper hover:text-body" aria-label="Tirar recebimento">
                    <X className="h-4 w-4" strokeWidth={2} />
                  </button>
                )}
              </li>
            ))}
          </ul>
          <button
            onClick={() => setLinhas((ls) => [...ls, { descricao: 'Outro recebimento', valor: txt(Math.max(0, centavos((nValor || 0) - soma))), vencimento: hoje }])}
            className="mt-1.5 inline-flex items-center gap-1 text-[13px] text-indigo hover:underline"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            Outro recebimento
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Rotulo htmlFor="fp-entrega" dica="opcional">Data de entrega</Rotulo>
            <Entrada id="fp-entrega" type="date" value={entrega} onChange={(e) => setEntrega(e.target.value)} />
            <p className="mt-1 text-[12px] text-faint">Aparece no calendário da produção.</p>
          </div>
        </div>

        <p className="text-[12px] text-faint">
          O pedido entra agora na Produção, em Aguardando. Cada recebimento aparece no Caixa, em Previsto, até alguém marcar como pago.
          A conversa fica em Pagamento pendente até o último pagamento. O cliente não recebe mensagem automática agora.
          {linhas.length > 0 && linhas[0].vencimento && ` Primeiro recebimento: ${dataBR(linhas[0].vencimento)}.`}
        </p>
        {erro && <p className="text-[13px] text-warn">{erro}</p>}
      </div>
    </Modal>
  )
}
