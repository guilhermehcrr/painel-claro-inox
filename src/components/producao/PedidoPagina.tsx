import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Check, Clock, MessageCircle, Pencil, Printer, RotateCcw, Trash2, TriangleAlert, X } from 'lucide-react'
import type { Estagio, Insumo, Lancamento, Pedido, PedidoEvento, Previsao } from '@/lib/types'
import { CANCELADO, ESTAGIOS, anterior, infoEstagio, posicao, proximo, type InfoEstagio } from '@/lib/estagios'
import { dataBR, hojeISO } from '@/lib/datas'
import { brl, desde, telefoneBonito } from '@/lib/format'
import { supabase } from '@/lib/supabase'
import { irPara } from '@/lib/rota'
import { useEventos, useTextosAviso, type SituacaoAviso } from '@/hooks/usePedidos'
import { mensagemErro, useAoVivo } from '@/hooks/useAoVivo'
import { Button } from '@/components/ui/button'
import { Carregando, Pagina, Painel, Vazio } from '@/components/ui/page'
import { Selo, SeloEstagio } from '@/components/ui/selo'
import { Modal } from '@/components/ui/modal'
import { Entrada, Rotulo, Texto, lerValor } from '@/components/ui/campo'
import { OrdemProducao } from './OrdemProducao'
import { MaterialEstoque, ResumoBaixa } from './MaterialEstoque'
import { useProdutos } from '@/hooks/useProdutos'
import { useBaixaPedido } from '@/hooks/useBaixa'
import { consumoDoPedido, itensParaBaixa, type Consumo } from '@/lib/baixa'
import { qtd } from '@/lib/estoque'
import { Anexos } from './Anexos'
import { PagarPrevisao } from '@/components/caixa/Previsto'
import { SITUACOES_PREVISAO, numerosPrevisao, situacaoPrevisao } from '@/lib/previsao'
import { cn } from '@/lib/utils'

interface Props {
  id: string | null
  /** Todos os pedidos, inclusive os excluídos (a página mostra e deixa restaurar) */
  pedidos: Pedido[]
  carregando: boolean
  ehAdmin: boolean
  meuId: string
  excluir: (id: number) => Promise<void>
  restaurar: (id: number) => Promise<void>
  mudarEstagio: (id: number, estagio: Estagio, rastreio?: string) => Promise<void>
  salvar: (id: number, dataEntrega: string | null, observacoes: string | null) => Promise<void>
  salvarValor: (id: number, valor: number) => Promise<void>
  salvarRastreio: (id: number, codigo: string) => Promise<void>
  salvarMedidasCorte: (id: number, medidas: Record<string, string>) => Promise<void>
  /** Estoque: para calcular o material do pedido (baixa e ordem de produção) */
  insumos: Insumo[]
  perdaGeral: number
}

const Voltar = () => (
  <a href="#/producao" className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink">
    <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} />
    Produção
  </a>
)

/** Pagamentos lançados no caixa para este pedido (só admin enxerga) */
function usePagamentos(pedidoId: number | null, ligado: boolean) {
  const [itens, setItens] = useState<Lancamento[]>([])
  const carregar = useCallback(async () => {
    if (!pedidoId || !ligado) return
    const { data } = await supabase
      .from('lancamentos')
      .select('*')
      .eq('pedido_id', pedidoId)
      .is('excluido_em', null)
      .order('data', { ascending: true })
    setItens(((data ?? []) as Lancamento[]).map((l) => ({ ...l, valor: Number(l.valor) })))
  }, [pedidoId, ligado])
  useEffect(() => {
    carregar()
  }, [carregar])
  useAoVivo(['lancamentos'], carregar, pedidoId ? `pedido_id=eq.${pedidoId}` : undefined, ligado && !!pedidoId)
  return itens
}

/** Recebimentos combinados ao fechar o pedido (previsão do caixa), com o que já foi pago */
function useRecebimentos(pedidoId: number | null, ligado: boolean) {
  const [itens, setItens] = useState<Previsao[]>([])
  const carregar = useCallback(async () => {
    if (!pedidoId || !ligado) return
    const { data } = await supabase
      .from('v_previsoes')
      .select('*')
      .eq('pedido_id', pedidoId)
      .order('vencimento', { ascending: true, nullsFirst: false })
    setItens(((data ?? []) as Previsao[]).map(numerosPrevisao))
  }, [pedidoId, ligado])
  useEffect(() => {
    carregar()
  }, [carregar])
  useAoVivo(['previsoes', 'lancamentos'], carregar, undefined, ligado && !!pedidoId)
  return { itens, recarregar: carregar }
}

function ConfirmarEstagio({
  p,
  destino,
  texto,
  onFechar,
  onConfirmar,
  baixa,
  devolve,
}: {
  p: Pedido
  destino: InfoEstagio
  texto: string | undefined
  onFechar: () => void
  onConfirmar: (rastreio: string) => Promise<void>
  /** Quando confirmar tira material do estoque: o que sai */
  baixa?: Consumo | null
  /** Quando confirmar devolve ao estoque o material que já tinha saído */
  devolve?: boolean
}) {
  const [rastreio, setRastreio] = useState(p.codigo_rastreio ?? '')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const cancelar = destino.id === 'cancelado'
  const reativar = p.estagio === 'cancelado'
  const avanca = !cancelar && !reativar && posicao(destino.id) > posicao(p.estagio)
  const previa =
    avanca && texto
      ? texto
          .replace('{numero}', p.numero)
          .replace('{rastreio}', rastreio.trim() ? ` Código de rastreio: ${rastreio.trim()}.` : '')
      : null

  async function confirmar() {
    setEnviando(true)
    setErro(null)
    try {
      await onConfirmar(rastreio)
      onFechar()
    } catch (e) {
      setErro(mensagemErro(e))
      setEnviando(false)
    }
  }

  return (
    <Modal
      aberto
      titulo={cancelar ? 'Cancelar pedido' : reativar ? 'Reativar pedido' : destino.acao}
      onFechar={onFechar}
      rodape={
        <>
          <Button variant="outline" size="sm" onClick={onFechar} disabled={enviando}>
            Voltar
          </Button>
          <Button size="sm" variant={cancelar ? 'outline' : 'default'} onClick={confirmar} disabled={enviando}
            className={cancelar ? 'border-warn text-warn hover:bg-warn-tint' : undefined}>
            {enviando ? 'Salvando…' : cancelar ? 'Cancelar pedido' : reativar ? 'Reativar pedido' : destino.acao}
          </Button>
        </>
      }
    >
      <p className="text-[14px] text-body">
        Pedido <strong className="font-semibold text-ink">{p.numero}</strong> de {p.nome_cliente || 'cliente sem nome'} vai de{' '}
        <SeloEstagio estagio={p.estagio} /> para <SeloEstagio estagio={destino.id} />.
      </p>

      {baixa && <ResumoBaixa consumo={baixa} />}
      {devolve && (
        <p className="mt-3 rounded-md bg-aco-tint px-3 py-2 text-[13px] text-aco">
          O material que saiu do estoque para este pedido volta sozinho para o estoque.
        </p>
      )}

      {destino.id === 'expedido' && (
        <div className="mt-4">
          <Rotulo htmlFor="rastreio" dica="opcional">Código de rastreio</Rotulo>
          <Entrada id="rastreio" value={rastreio} onChange={(e) => setRastreio(e.target.value)} placeholder="Ex.: JD123456789BR" />
        </div>
      )}

      {cancelar && (
        <p className="mt-3 text-[14px] text-muted">
          O pedido sai da produção e do calendário. O cliente não recebe mensagem, e os pagamentos lançados continuam no caixa.
        </p>
      )}

      {reativar && (
        <p className="mt-3 text-[14px] text-muted">O pedido volta para a produção como aguardando. O cliente não recebe mensagem.</p>
      )}
      {!cancelar && !reativar && !avanca && (
        <p className="mt-3 text-[14px] text-muted">Voltar um estágio serve para corrigir. O cliente não recebe mensagem.</p>
      )}

      {previa && p.telefone && (
        <div className="mt-4">
          <p className="mb-1.5 text-[13px] font-medium text-body">O cliente recebe no WhatsApp:</p>
          <div className="rounded-lg rounded-tr-sm bg-aco-tint px-3 py-2 text-[14px] text-ink">{previa}</div>
        </div>
      )}
      {previa && !p.telefone && (
        <p className="mt-3 text-[13px] text-warn">Este pedido não tem telefone. O estágio muda, mas ninguém é avisado.</p>
      )}

      {erro && <p className="mt-3 text-[13px] text-warn">{erro}</p>}
    </Modal>
  )
}

function SituacaoDoAviso({ s }: { s: SituacaoAviso | undefined }) {
  const [, redesenhar] = useState(0)
  const idade = s ? Date.now() - new Date(s.criado_em).getTime() : 0
  // Passados 2 minutos sem confirmação, troca "enviando" pelo aviso
  useEffect(() => {
    if (!s || s.wa_id || idade >= 120_000) return
    const t = setTimeout(() => redesenhar((n) => n + 1), 120_000 - idade + 500)
    return () => clearTimeout(t)
  }, [s, idade])
  if (!s) return null
  if (s.wa_id)
    return (
      <span className="inline-flex items-center gap-1 text-ok">
        <Check className="h-3.5 w-3.5" strokeWidth={2.25} /> cliente avisado
      </span>
    )
  const recente = idade < 120_000
  return recente ? (
    <span className="inline-flex items-center gap-1 text-muted">
      <Clock className="h-3.5 w-3.5" strokeWidth={2} /> enviando aviso
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-warn">
      <TriangleAlert className="h-3.5 w-3.5" strokeWidth={2} /> aviso não confirmado, confira na conversa
    </span>
  )
}

function textoEvento(e: PedidoEvento) {
  switch (e.tipo) {
    case 'criado':
      return 'Pedido criado pelo lançamento no caixa'
    case 'estagio':
      return `Passou para ${infoEstagio(e.para as Estagio).nome.toLowerCase()}`
    case 'data_entrega':
      return e.para ? `Data de entrega marcada para ${dataBR(e.para)}` : 'Data de entrega removida'
    case 'valor':
      return `Valor do pedido alterado de ${brl(Number(e.de))} para ${brl(Number(e.para))}`
    case 'observacoes':
      return 'Observações editadas'
    case 'excluido':
      return 'Pedido excluído, com os pagamentos do caixa'
    case 'restaurado':
      return 'Pedido restaurado'
    case 'anexo':
      return `Anexou ${e.para ?? 'um arquivo'}`
    case 'anexo_removido':
      return `Apagou o anexo ${e.para ?? ''}`
  }
}

/** Confirma a exclusão do pedido, dizendo o que sai junto */
function ConfirmarExclusao({
  p,
  pagamentos,
  onFechar,
  onConfirmar,
}: {
  p: Pedido
  pagamentos: number
  onFechar: () => void
  onConfirmar: () => Promise<void>
}) {
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  async function confirmar() {
    setEnviando(true)
    setErro(null)
    try {
      await onConfirmar()
      onFechar()
    } catch (e) {
      setErro(mensagemErro(e))
      setEnviando(false)
    }
  }
  return (
    <Modal
      aberto
      titulo="Excluir pedido"
      onFechar={onFechar}
      rodape={
        <>
          <Button variant="outline" size="sm" onClick={onFechar} disabled={enviando}>
            Voltar
          </Button>
          <Button size="sm" variant="outline" className="border-warn text-warn hover:bg-warn-tint" onClick={confirmar} disabled={enviando}>
            {enviando ? 'Excluindo…' : 'Excluir pedido'}
          </Button>
        </>
      }
    >
      <p className="text-[14px] text-body">
        O pedido <strong className="font-semibold text-ink">{p.numero}</strong> de {p.nome_cliente || 'cliente sem nome'} sai da
        produção, do calendário e do a receber.
      </p>
      <p className="mt-2 text-[14px] text-muted">
        {pagamentos > 0
          ? `${pagamentos === 1 ? 'O pagamento lançado' : `Os ${pagamentos} pagamentos lançados`} para ele ${pagamentos === 1 ? 'sai' : 'saem'} do caixa junto. `
          : ''}
        O cliente não recebe mensagem. Dá para restaurar depois, com tudo de volta.
      </p>
      <p className="mt-2 text-[13px] text-muted">
        Se o pedido foi lançado no orçamento errado, exclua e lance de novo no certo.
      </p>
      {erro && <p className="mt-3 text-[13px] text-warn">{erro}</p>}
    </Modal>
  )
}

export function PedidoPagina({
  id, pedidos, carregando, ehAdmin, meuId, excluir, restaurar, mudarEstagio, salvar, salvarValor, salvarRastreio, salvarMedidasCorte,
  insumos, perdaGeral,
}: Props) {
  const p = pedidos.find((x) => String(x.id) === id) ?? null
  const { eventos, avisos } = useEventos(p?.id ?? null, p?.telefone ?? null)
  const textos = useTextosAviso()
  const pagamentos = usePagamentos(p?.id ?? null, ehAdmin)
  const recebimentos = useRecebimentos(p?.id ?? null, ehAdmin)
  const [receber, setReceber] = useState<Previsao | null>(null)
  const [destino, setDestino] = useState<InfoEstagio | null>(null)
  const [dataEntrega, setDataEntrega] = useState('')
  const [obs, setObs] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null)
  const [editandoValor, setEditandoValor] = useState(false)
  const [valorTexto, setValorTexto] = useState('')
  const [rastreio, setRastreio] = useState('')
  const [confirmarExclusao, setConfirmarExclusao] = useState(false)
  const [restaurando, setRestaurando] = useState(false)
  const [erroRestaurar, setErroRestaurar] = useState<string | null>(null)
  const [avisoEstoque, setAvisoEstoque] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null)

  // Material do pedido pela lista técnica (para a baixa e para a ordem de produção)
  const cadastro = useProdutos()
  const baixa = useBaixaPedido(p?.id ?? null)
  const consumo = useMemo(
    () =>
      p && !cadastro.carregando
        ? consumoDoPedido(p, { produtos: cadastro.produtos, variacoes: cadastro.variacoes, linhas: cadastro.linhas, insumos, perdaGeral })
        : null,
    [p, cadastro.carregando, cadastro.produtos, cadastro.variacoes, cadastro.linhas, insumos, perdaGeral],
  )

  // Quando o pedido muda no banco (outra pessoa salvou), o formulário acompanha
  useEffect(() => {
    setDataEntrega(p?.data_entrega ?? '')
    setObs(p?.observacoes ?? '')
  }, [p?.id, p?.data_entrega, p?.observacoes])
  useEffect(() => setRastreio(p?.codigo_rastreio ?? ''), [p?.id, p?.codigo_rastreio])

  if (carregando) return <Carregando />
  if (!p)
    return (
      <Pagina titulo="Pedido não encontrado" voltar={<Voltar />}>
        <Vazio titulo="Esse pedido não existe ou foi apagado">Volte para a produção e escolha outro.</Vazio>
      </Pagina>
    )

  const excluido = !!p.excluido_em
  const seguinte = excluido || p.estagio === 'cancelado' ? null : proximo(p.estagio)
  const anteriorEst = excluido ? null : p.estagio === 'cancelado' ? (ehAdmin ? ESTAGIOS[0] : null) : anterior(p.estagio)
  const mudouForm = (dataEntrega || '') !== (p.data_entrega ?? '') || obs.trim() !== (p.observacoes ?? '')
  const recebido = pagamentos.filter((l) => l.tipo === 'entrada').reduce((s, l) => s + l.valor, 0)
  const falta = Math.max(p.valor - recebido, 0)
  // Sai de "Aguardando" para a produção (ou além) sem baixa ativa: o material sai do estoque
  const vaiBaixar = (d: InfoEstagio) =>
    !excluido && p.estagio === 'aguardando' && d.id !== 'cancelado' && posicao(d.id) > 0 &&
    !baixa.ativa && !!consumo && !consumo.semMedidas && consumo.itens.length > 0

  async function salvarEntrega() {
    setSalvando(true)
    setAviso(null)
    try {
      await salvar(p!.id, dataEntrega || null, obs)
      setAviso({ tipo: 'ok', texto: 'Salvo.' })
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagemErro(e) })
    }
    setSalvando(false)
  }

  async function salvarCodigo() {
    try {
      await salvarRastreio(p!.id, rastreio)
      setAviso({ tipo: 'ok', texto: 'Código salvo.' })
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagemErro(e) })
    }
  }

  async function voltarPedido() {
    setRestaurando(true)
    setErroRestaurar(null)
    try {
      await restaurar(p!.id)
    } catch (e) {
      setErroRestaurar(mensagemErro(e))
    }
    setRestaurando(false)
  }

  async function salvarNovoValor() {
    const v = lerValor(valorTexto)
    if (!Number.isFinite(v) || v < 0) {
      setAviso({ tipo: 'erro', texto: 'Valor inválido. Use o formato 1.830,00.' })
      return
    }
    try {
      await salvarValor(p!.id, v)
      setEditandoValor(false)
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagemErro(e) })
    }
  }

  return (
    <Pagina
      voltar={<Voltar />}
      titulo={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          Pedido {p.numero} <SeloEstagio estagio={p.estagio} className="text-[13px]" />
        </span>
      }
      subtitulo={
        <span className="flex flex-wrap items-center gap-x-3">
          <span className="text-ink">{p.nome_cliente || 'Sem nome'}</span>
          {p.telefone && (
            <a href={`#/conversas/${p.telefone}`} className="inline-flex items-center gap-1 text-indigo hover:underline">
              <MessageCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
              {telefoneBonito(p.telefone)}
            </a>
          )}
        </span>
      }
      acoes={
        <>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" strokeWidth={1.75} />
            Imprimir ordem
          </Button>
          {seguinte && (
            <Button size="sm" onClick={() => setDestino(seguinte)}>
              {seguinte.acao}
            </Button>
          )}
        </>
      }
    >
      {avisoEstoque && (
        <div
          role="status"
          className={cn(
            'mb-5 flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-[14px]',
            avisoEstoque.tipo === 'ok' ? 'border-ok/30 bg-ok-tint text-ok' : 'border-warn/30 bg-warn-tint text-warn',
          )}
        >
          <span>{avisoEstoque.texto}</span>
          <button onClick={() => setAvisoEstoque(null)} aria-label="Fechar aviso" className="shrink-0 opacity-70 hover:opacity-100">
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      )}

      {excluido && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/30 bg-warn-tint px-4 py-3">
          <div className="text-[14px] text-warn">
            <p className="font-medium">
              Pedido excluído{p.excluido_por_nome ? ` por ${p.excluido_por_nome}` : ''} {desde(p.excluido_em)}
            </p>
            <p className="text-[13px]">Está fora da produção, do calendário e do caixa.</p>
            {erroRestaurar && <p className="mt-1 text-[13px] font-medium">{erroRestaurar}</p>}
          </div>
          {ehAdmin && (
            <Button size="sm" variant="outline" onClick={voltarPedido} disabled={restaurando}>
              <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
              {restaurando ? 'Restaurando…' : 'Restaurar pedido'}
            </Button>
          )}
        </div>
      )}

      {/* Régua grande com o nome de cada estágio */}
      <ol className="mb-5 grid grid-cols-5 gap-1" aria-label="Estágios do pedido">
        {ESTAGIOS.map((e, i) => {
          const feito = p.estagio !== 'cancelado' && i <= posicao(p.estagio)
          return (
            <li key={e.id}>
              <span className={cn('block h-1.5 rounded-full', feito ? e.cor : 'bg-hair')} />
              <span className={cn('mt-1.5 block truncate text-[12px]', feito ? 'font-medium text-ink' : 'text-faint')}>
                {e.nome}
              </span>
            </li>
          )
        })}
      </ol>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <OrdemProducao key={p.id} p={p} consumo={consumo} onSalvarMedidas={(m) => salvarMedidasCorte(p.id, m)} />
          {consumo && <MaterialEstoque p={p} consumo={consumo} baixa={baixa} ehAdmin={ehAdmin} onAviso={setAvisoEstoque} />}
        </div>

        <div className="space-y-4">
          <Painel titulo="Entrega" corpo="space-y-3 px-4 py-4">
            <div>
              <Rotulo htmlFor="data-entrega">Data de entrega</Rotulo>
              <Entrada id="data-entrega" type="date" value={dataEntrega} onChange={(e) => setDataEntrega(e.target.value)} />
            </div>
            {(p.estagio === 'expedido' || p.estagio === 'entregue') && (
              <div>
                <Rotulo htmlFor="rastreio-pedido" dica="corrigir não manda mensagem">Código de rastreio</Rotulo>
                <div className="flex gap-2">
                  <Entrada id="rastreio-pedido" value={rastreio} onChange={(e) => setRastreio(e.target.value)} className="font-mono" />
                  <Button size="sm" variant="outline" className="h-10" onClick={salvarCodigo}
                    disabled={rastreio.trim() === (p.codigo_rastreio ?? '')}>
                    Salvar
                  </Button>
                </div>
              </div>
            )}
            <div>
              <Rotulo htmlFor="obs">Observações para a oficina</Rotulo>
              <Texto id="obs" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: cliente pediu acabamento escovado" />
            </div>
            <div className={cn('flex items-center gap-3', excluido && 'hidden')}>
              <Button size="sm" onClick={salvarEntrega} disabled={!mudouForm || salvando}>
                {salvando ? 'Salvando…' : 'Salvar'}
              </Button>
              {aviso && <span className={cn('text-[13px]', aviso.tipo === 'ok' ? 'text-ok' : 'text-warn')}>{aviso.texto}</span>}
            </div>
          </Painel>

          {ehAdmin && (
            <Painel
              titulo="Pagamento"
              acao={
                !excluido && (
                  <button onClick={() => irPara('caixa', `pagar-${p.id}`)} className="text-[13px] text-indigo hover:underline">
                    Lançar pagamento
                  </button>
                )
              }
              corpo="px-4 py-3"
            >
              <dl className="space-y-2 text-[14px]">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted">Valor do pedido</dt>
                  {editandoValor ? (
                    <dd className="flex items-center gap-1.5">
                      <Entrada
                        autoFocus
                        inputMode="decimal"
                        value={valorTexto}
                        onChange={(e) => setValorTexto(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && salvarNovoValor()}
                        className="h-8 w-28 text-right"
                      />
                      <Button size="sm" className="h-8" onClick={salvarNovoValor}>
                        OK
                      </Button>
                    </dd>
                  ) : (
                    <dd className="flex items-center gap-1.5">
                      <span className="tnum font-medium text-ink">{brl(p.valor)}</span>
                      {!excluido && (
                      <button
                        onClick={() => {
                          setValorTexto(p.valor.toFixed(2).replace('.', ','))
                          setEditandoValor(true)
                        }}
                        className="rounded p-1 text-faint hover:bg-paper hover:text-body"
                        aria-label="Mudar valor do pedido"
                      >
                        <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                      )}
                    </dd>
                  )}
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">Recebido</dt>
                  <dd className="tnum font-medium text-ok">{brl(recebido)}</dd>
                </div>
                <div className="flex justify-between border-t border-hair pt-2">
                  <dt className="font-medium text-ink">Falta receber</dt>
                  <dd className={cn('tnum font-semibold', falta > 0 ? 'text-warn' : 'text-ink')}>{brl(falta)}</dd>
                </div>
              </dl>
              {recebimentos.itens.some((r) => r.id > 0) && (
                <div className="mt-3 border-t border-hair pt-3">
                  <p className="mb-1.5 text-[12px] font-medium text-muted">Combinado com o cliente</p>
                  <ul className="space-y-1.5 text-[13px]">
                    {recebimentos.itens.filter((r) => r.id > 0).map((r) => {
                      const s = situacaoPrevisao(r, hojeISO())
                      return (
                        <li key={r.id} className="flex items-center gap-2">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-ink">{r.descricao.replace(/ · pedido .*$/, '')}</span>
                            <span className={cn('block text-[12px]', s === 'atrasada' ? 'text-warn' : 'text-muted')}>
                              {r.vencimento ? dataBR(r.vencimento) : 'sem data'}
                              {s === 'atrasada' && ', atrasado'}
                              {r.em_aberto > 0 && r.em_aberto < r.valor && `, falta ${brl(r.em_aberto)}`}
                            </span>
                          </span>
                          <span className="tnum shrink-0">{brl(r.valor)}</span>
                          {s === 'paga' ? (
                            <Selo tom={SITUACOES_PREVISAO.paga.tom}>Pago</Selo>
                          ) : (
                            !excluido && (
                              <button onClick={() => setReceber(r)} className="shrink-0 rounded border border-ok/40 px-2 py-0.5 text-[12px] text-ok hover:bg-ok-tint">
                                Recebido
                              </button>
                            )
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
              {pagamentos.length > 0 && (
                <ul className="mt-3 space-y-1 border-t border-hair pt-3 text-[13px]">
                  {pagamentos.map((l) => (
                    <li key={l.id} className="flex justify-between gap-2">
                      <span className="truncate text-muted">
                        {dataBR(l.data)}{l.descricao ? `, ${l.descricao}` : ''}
                      </span>
                      <span className={cn('tnum shrink-0', l.tipo === 'entrada' ? 'text-ok' : 'text-warn')}>
                        {l.tipo === 'saida' && '− '}
                        {brl(l.valor)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Painel>
          )}

          <Anexos pedidoId={p.id} ehAdmin={ehAdmin} meuId={meuId} somenteLeitura={excluido} />

          <Painel titulo="Histórico">
            {eventos.length ? (
              <ol className="px-4 py-3">
                {eventos.map((e) => (
                  <li key={e.id} className="relative border-l border-hair pb-3 pl-4 last:pb-0">
                    <span className="absolute -left-[4.5px] top-1.5 h-2 w-2 rounded-full bg-faint" />
                    <p className="text-[14px] text-ink">{textoEvento(e)}</p>
                    <p className="text-[12px] text-muted">
                      {e.feito_por_nome ? `${e.feito_por_nome}, ` : ''}
                      {desde(e.criado_em)}
                    </p>
                    {e.mensagem_id && (
                      <p className="mt-0.5 text-[12px]">
                        <SituacaoDoAviso s={avisos[e.mensagem_id]} />
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="px-4 py-4 text-[14px] text-muted">Sem histórico ainda.</p>
            )}
          </Painel>

          <div className="flex flex-wrap gap-2">
            {anteriorEst && (
              <Button variant="ghost" size="sm" onClick={() => setDestino(anteriorEst)}>
                {p.estagio === 'cancelado' ? 'Reativar pedido' : `Voltar para ${anteriorEst.nome.toLowerCase()}`}
              </Button>
            )}
            {ehAdmin && !excluido && p.estagio !== 'cancelado' && p.estagio !== 'entregue' && (
              <Button variant="ghost" size="sm" className="text-warn hover:bg-warn-tint hover:text-warn" onClick={() => setDestino(CANCELADO)}>
                Cancelar pedido
              </Button>
            )}
            {ehAdmin && !excluido && (
              <Button variant="ghost" size="sm" className="text-warn hover:bg-warn-tint hover:text-warn" onClick={() => setConfirmarExclusao(true)}>
                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                Excluir pedido
              </Button>
            )}
          </div>
        </div>
      </div>

      {receber && (
        <PagarPrevisao
          p={receber}
          onFechar={() => setReceber(null)}
          onPagar={async (data, valor) => {
            const { error } = await supabase.rpc('pagar_previsao', { p_id: receber.id, p_data: data, p_valor: valor })
            if (error) throw new Error(mensagemErro(error.message))
            await recebimentos.recarregar()
          }}
        />
      )}

      {/* Cópia limpa para o papel: fica direto no body, assim o resto da tela
          some da impressão de verdade (sem folha em branco no fim) */}
      {createPortal(
        <div className="so-imprimir">
          <OrdemProducao p={p} impressao consumo={consumo} />
        </div>,
        document.body,
      )}

      {confirmarExclusao && (
        <ConfirmarExclusao
          p={p}
          pagamentos={pagamentos.length}
          onFechar={() => setConfirmarExclusao(false)}
          onConfirmar={() => excluir(p.id)}
        />
      )}

      {destino && (
        <ConfirmarEstagio
          p={p}
          destino={destino}
          texto={textos[destino.id]}
          onFechar={() => setDestino(null)}
          baixa={vaiBaixar(destino) ? consumo : null}
          devolve={!!baixa.ativa && (destino.id === 'aguardando' || destino.id === 'cancelado')}
          onConfirmar={async (rastreio) => {
            const baixar = vaiBaixar(destino)
            await mudarEstagio(p.id, destino.id, rastreio)
            if (!baixar || !consumo) return
            // A produção já começou: se a baixa falhar, o pedido segue e o quadro mostra "Dar baixa agora"
            try {
              const r = await baixa.darBaixa(itensParaBaixa(consumo))
              const neg = r?.negativos ?? []
              setAvisoEstoque({
                tipo: 'ok',
                texto: neg.length
                  ? `O material saiu do estoque. Ficou negativo: ${neg.map((n) => `${n.nome} (${qtd(Number(n.saldo), n.unidade as Insumo['unidade'])})`).join(', ')}.`
                  : 'O material saiu do estoque.',
              })
            } catch (e) {
              setAvisoEstoque({ tipo: 'erro', texto: `A produção começou, mas a baixa do estoque não foi feita: ${mensagemErro(e)}` })
            }
          }}
        />
      )}
    </Pagina>
  )
}
