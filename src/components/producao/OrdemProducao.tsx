import { useMemo, useState } from 'react'
import { Pencil } from 'lucide-react'
import type { Pedido } from '@/lib/types'
import { medidaParte, type Consumo } from '@/lib/baixa'
import { numero, qtd as qtdEstoque } from '@/lib/estoque'
import { dataBR, diaLocal } from '@/lib/datas'
import { telefoneBonito } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Texto } from '@/components/ui/campo'

/** mm -> "80,5 cm" */
const cm = (mm: number | null | undefined) =>
  mm == null || !Number.isFinite(Number(mm)) ? '—' : `${String(Math.round(Number(mm)) / 10).replace('.', ',')} cm`

const mmTexto = (mm: number | null | undefined) =>
  mm == null ? '' : `${Math.round(Number(mm)).toLocaleString('pt-BR')} mm`

/** Medida de um material da conta antiga (quando a lista técnica não cobre o pedido) */
const medidaMaterial = (m: { mm?: number | null; unidades?: number | null }) =>
  m.mm != null ? mmTexto(m.mm) : m.unidades != null ? `${m.unidades} un` : '—'

function Secao({ titulo, acao, children, className }: { titulo: string; acao?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('break-inside-avoid border-t border-hair px-5 py-4 print:px-0 print:py-2.5', className)}>
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-semibold text-muted">{titulo}</h3>
        {acao && <div className="print:hidden">{acao}</div>}
      </div>
      {children}
    </section>
  )
}

/**
 * Medidas da via do corte reescritas no pedido. Texto livre (ex.: "700 mm, cortar
 * 45° nas pontas"), só para o papel: o estoque continua pela medida calculada.
 */
const chaveParte = (codigo: string, linha: number) => `${codigo}|${linha}`
const chaveMaterial = (i: number) => `material|${i}`

interface EdicaoMedidas {
  /** O que está salvo no pedido */
  salvas: Record<string, string>
  editando: boolean
  rascunho: Record<string, string>
  mudar: (chave: string, texto: string) => void
}

function CelulaMedida({ chave, calculada, ed }: { chave: string; calculada: string; ed: EdicaoMedidas }) {
  if (ed.editando) {
    const v = ed.rascunho[chave] ?? calculada
    const mudou = v.trim() !== '' && v.trim() !== calculada
    return (
      <td className="py-1 text-right align-top">
        <Texto
          rows={1}
          value={v}
          onChange={(e) => ed.mudar(chave, e.target.value)}
          placeholder={calculada}
          aria-label={`Medida (calculada: ${calculada})`}
          className={cn(
            'h-auto min-h-0 w-full min-w-[8rem] resize-none px-2 py-1.5 text-right text-[13px] leading-snug [field-sizing:content] sm:w-60',
            mudou && 'border-indigo',
          )}
        />
        {mudou && (
          <button
            type="button"
            onClick={() => ed.mudar(chave, calculada)}
            className="mt-0.5 block w-full text-right text-[11px] text-muted hover:text-ink"
          >
            calculado: {calculada} · voltar
          </button>
        )}
      </td>
    )
  }
  const texto = ed.salvas[chave]
  if (texto) {
    return (
      <td className="py-1.5 text-right align-top text-ink print:py-[3px]">
        <div className="ml-auto min-w-[7rem] max-w-[16rem] whitespace-pre-wrap font-medium">{texto}</div>
        <div className="text-[11px] text-muted print:hidden">calculado: {calculada}</div>
      </td>
    )
  }
  return <td className="tnum whitespace-nowrap py-1.5 text-right font-mono text-ink print:py-[3px]">{calculada}</td>
}

function Medida({ rotulo, valor, texto }: { rotulo: string; valor: string; texto?: boolean }) {
  return (
    <div>
      <dt className="text-[12px] text-muted">{rotulo}</dt>
      <dd className={cn('text-[16px] text-ink', texto ? 'font-medium' : 'font-mono')}>{valor}</dd>
    </div>
  )
}

/** Cabeçalho de cada folha impressa: número e nome do pedido no canto de cima, à esquerda */
function CabecalhoFolha({ p, via }: { p: Pedido; via: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b-2 border-ink pb-2">
      <div className="text-left">
        <p className="text-[19px] font-semibold leading-tight text-ink">
          Pedido {p.numero}
          <span className="font-normal text-body"> · {p.nome_cliente || 'Sem nome'}</span>
        </p>
        <p className="text-[12px] text-muted">Claro Inox, ordem de produção · {via}</p>
      </div>
      <dl className="grid shrink-0 grid-cols-2 gap-x-4 text-[12px]">
        <dt className="text-muted">Fechado em</dt>
        <dd className="tnum text-ink">{dataBR(diaLocal(p.criado_em))}</dd>
        <dt className="text-muted">Entrega</dt>
        <dd className="tnum font-medium text-ink">{p.data_entrega ? dataBR(p.data_entrega) : 'sem data'}</dd>
      </dl>
    </div>
  )
}

/**
 * Uma via (folha) da ordem. É uma tabela de propósito: o navegador repete o
 * cabeçalho (thead) no topo de cada página quando a via passa de uma folha.
 */
function Via({ p, via, children, className }: { p: Pedido; via: string; children: React.ReactNode; className?: string }) {
  return (
    <table className={cn('w-full border-collapse', className)}>
      <thead>
        <tr>
          <td className="pb-1">
            <CabecalhoFolha p={p} via={via} />
          </td>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td className="align-top">{children}</td>
        </tr>
      </tbody>
    </table>
  )
}

/**
 * Ordem de produção: o que a oficina precisa para cortar, soldar e conferir.
 * Sem preço. A mesma peça aparece na tela e no papel (Imprimir).
 */
/**
 * Insumos pela lista técnica do estoque: o que cortar de cada peça e, no fim,
 * o total que sai do estoque (com a perda de corte). É a mesma conta da baixa.
 */
function InsumosDaLista({ c, ed }: { c: Consumo; ed: EdicaoMedidas }) {
  const perdas = [...new Set(c.itens.map((i) => i.perda_pct))]
  return (
    <>
      <div className="overflow-x-auto print:overflow-visible">
      <table className="w-full text-left text-[13px] print:text-[11.5px]">
        <thead className="text-muted">
          <tr className="border-b border-hair">
            <th className="py-1.5 pr-3 font-medium print:py-1">Parte</th>
            <th className="py-1.5 pr-3 font-medium">Material</th>
            <th className="py-1.5 text-right font-medium">Medida</th>
          </tr>
        </thead>
        {c.pecas.filter((pc) => pc.partes.length > 0).map((pc) => (
          <tbody key={pc.codigo} className="break-inside-avoid">
            <tr>
              <td colSpan={3} className="pb-1 pt-2.5 text-[13px] font-semibold text-ink print:pb-0.5 print:pt-1.5 print:text-[12px]">
                {pc.quantidade}× {pc.nome}
                {pc.quantidade > 1 && <span className="font-normal text-muted"> · medidas de 1 peça</span>}
              </td>
            </tr>
            {pc.partes.map((pt, i) => (
              <tr key={`${pt.linha}-${i}`} className="border-b border-hair/70">
                <td className="py-1.5 pl-3 pr-3 text-ink print:py-[3px]">{pt.descricao}</td>
                <td className="py-1.5 pr-3 text-body print:py-[3px]">{pt.insumo?.nome ?? '—'}</td>
                <CelulaMedida chave={chaveParte(pc.codigo, pt.linha)} calculada={medidaParte(pt.porPeca, pt.insumo?.unidade)} ed={ed} />
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      </div>
      {c.itens.length > 0 && (
        // Só na tela: no papel da oficina o total não sai
        <div className="mt-3 rounded-md bg-paper px-3 py-2 text-[13px] print:hidden">
          <p className="mb-1 font-medium text-ink">
            Total que sai do estoque
            {perdas.length === 1 && perdas[0] > 0 && <span className="font-normal text-muted"> (com {numero(perdas[0], 2)}% de perda)</span>}
          </p>
          <ul className="grid gap-x-6 gap-y-0.5 sm:grid-cols-2 print:grid-cols-2">
            {c.itens.map((i) => (
              <li key={i.insumo_id} className="flex justify-between gap-3">
                <span className="truncate text-body">{i.insumo?.nome ?? `Insumo ${i.insumo_id}`}</span>
                <span className="tnum shrink-0 font-mono text-ink">{qtdEstoque(i.quantidade, i.insumo?.unidade ?? 'un')}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

export function OrdemProducao({
  p, impressao, consumo, onSalvarMedidas,
}: {
  p: Pedido
  impressao?: boolean
  consumo?: Consumo | null
  /** Na tela: deixa reescrever as medidas da via do corte (só a impressão muda) */
  onSalvarMedidas?: (medidas: Record<string, string>) => Promise<void>
}) {
  const e = p.detalhe?.entrada
  const qtd = Number(e?.quantidade ?? p.resumo?.quantidade) || 1
  const modelo = (e?.modelo ?? p.resumo?.modelo) === 'apoio' ? 'Flutuante (apoio)' : 'Fixo'
  const pecas = p.detalhe?.pecas ?? []
  const materiais = Array.isArray(p.detalhe?.materiais) ? p.detalhe!.materiais : []
  const temExternas = p.a_mm || p.b_mm || p.c_mm
  // Com a lista técnica do estoque cobrindo o pedido, os insumos vêm dela (a mesma
  // conta da baixa). Sem cadastro, fica a conta antiga que veio do orçamento.
  const usaLista = !!consumo && !consumo.semMedidas && consumo.pecas.some((pc) => pc.partes.length > 0)

  // Medidas reescritas para a impressão
  const salvas = useMemo(() => {
    const m = p.medidas_corte
    return m && typeof m === 'object' && !Array.isArray(m) ? (m as Record<string, string>) : {}
  }, [p.medidas_corte])
  const calculadas = useMemo(() => {
    const m: Record<string, string> = {}
    if (usaLista && consumo) {
      for (const pc of consumo.pecas) for (const pt of pc.partes) m[chaveParte(pc.codigo, pt.linha)] = medidaParte(pt.porPeca, pt.insumo?.unidade)
    } else {
      materiais.forEach((mt, i) => { m[chaveMaterial(i)] = medidaMaterial(mt) })
    }
    return m
  }, [usaLista, consumo, materiais])
  const [editando, setEditando] = useState(false)
  const [rascunho, setRascunho] = useState<Record<string, string>>({})
  const [salvando, setSalvando] = useState(false)
  const [erroMedidas, setErroMedidas] = useState<string | null>(null)
  const ed: EdicaoMedidas = {
    salvas,
    editando: editando && !impressao,
    rascunho,
    mudar: (chave, texto) => setRascunho((r) => ({ ...r, [chave]: texto })),
  }
  const podeEditar = !impressao && !!onSalvarMedidas && Object.keys(calculadas).length > 0
  const qtdEditadas = Object.keys(salvas).filter((k) => k in calculadas).length

  function comecarEdicao() {
    setRascunho({ ...salvas })
    setErroMedidas(null)
    setEditando(true)
  }

  async function salvarMedidas() {
    if (!onSalvarMedidas) return
    // Só vai o que ficou diferente da conta. Vazio volta para o calculado.
    const final: Record<string, string> = {}
    for (const [k, v] of Object.entries(rascunho)) {
      const t = v.trim()
      if (k in calculadas && t && t !== calculadas[k]) final[k] = t
    }
    setSalvando(true)
    setErroMedidas(null)
    try {
      await onSalvarMedidas(final)
      setEditando(false)
    } catch (e) {
      setErroMedidas(e instanceof Error ? e.message : 'Não consegui salvar as medidas.')
    } finally {
      setSalvando(false)
    }
  }

  const acaoMedidas = podeEditar && !editando && (
    <button type="button" onClick={comecarEdicao} className="inline-flex items-center gap-1.5 text-[13px] text-indigo hover:underline">
      <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
      Editar medidas
    </button>
  )

  const rodapeMedidas = !impressao && (editando || qtdEditadas > 0) && (
    <div className="mt-3 space-y-2 border-t border-hair pt-3 print:hidden">
      {editando ? (
        <>
          <p className="text-[12px] text-muted">
            Escreva a medida do jeito que deve sair no papel, com a orientação de corte. Vale só para a impressão deste pedido:
            o estoque continua pela medida calculada. Campo vazio volta para o calculado.
          </p>
          {erroMedidas && <p className="text-[13px] text-warn">{erroMedidas}</p>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEditando(false)} disabled={salvando}>Cancelar</Button>
            <Button size="sm" onClick={salvarMedidas} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar medidas'}</Button>
          </div>
        </>
      ) : (
        <p className="text-[12px] text-muted">
          {qtdEditadas === 1 ? '1 medida reescrita' : `${qtdEditadas} medidas reescritas`} para a impressão. O estoque segue a medida calculada.
        </p>
      )}
    </div>
  )

  const sondagem = (
    <>
        <Secao titulo="Cliente">
          <p className="text-[15px] font-medium text-ink">{p.nome_cliente || 'Sem nome'}</p>
          <p className="text-[13px] text-muted">
            {telefoneBonito(p.telefone)}
            {p.cep && <span>, CEP {p.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2')}</span>}
          </p>
        </Secao>

        <Secao titulo={qtd > 1 ? `Medidas (${qtd} suportes iguais)` : 'Medidas'}>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
            <Medida rotulo="X, largura interna" valor={cm(e?.X)} />
            <Medida rotulo="Y, profundidade interna" valor={cm(e?.Y)} />
            <Medida rotulo="Altura do suporte" valor={cm(e?.altura)} />
            <Medida rotulo="Níveis de altura" valor={e?.niveis != null ? String(e.niveis) : String(p.resumo?.niveis ?? '—')} />
            <Medida rotulo="Modelo" valor={modelo} texto />
            {e?.perfil && <Medida rotulo="Perfil" valor={String(e.perfil)} texto />}
          </dl>
          {temExternas ? (
            <p className="mt-3 text-[13px] text-muted">
              Externas da churrasqueira: A {cm(p.a_mm)}, B {cm(p.b_mm)}, C {cm(p.c_mm)}
            </p>
          ) : null}
        </Secao>

        {pecas.length > 0 && (
          <Secao titulo="Peças">
            <ul className="space-y-2">
              {pecas.map((pc, i) => (
                <li key={i} className="flex gap-3">
                  <span className="tnum w-8 shrink-0 text-right font-mono text-[15px] font-medium text-ink">{pc.quantidade}×</span>
                  <span className="min-w-0">
                    <span className="block text-[14px] font-medium text-ink">{pc.nome}</span>
                    {pc.descricao && (
                      <span className="block text-[13px] text-muted">
                        {Array.isArray(pc.descricao) ? pc.descricao.join('. ') : pc.descricao}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Secao>
        )}
    </>
  )

  const corte = (
    <>
        {usaLista && consumo && (
          <Secao titulo="Insumos" acao={acaoMedidas}>
            <InsumosDaLista c={consumo} ed={ed} />
            {rodapeMedidas}
          </Secao>
        )}

        {!usaLista && materiais.length > 0 && (
          <Secao titulo={qtd > 1 ? `Insumos de 1 suporte (multiplicar por ${qtd})` : 'Insumos'} acao={acaoMedidas}>
            <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full text-left text-[13px]">
              <thead className="text-muted">
                <tr className="border-b border-hair">
                  <th className="py-1.5 pr-3 font-medium">Item</th>
                  <th className="py-1.5 pr-3 font-medium">Material</th>
                  <th className="py-1.5 text-right font-medium">Medida</th>
                </tr>
              </thead>
              <tbody>
                {materiais.map((m, i) => (
                  <tr key={i} className="border-b border-hair/70 last:border-b-0">
                    <td className="py-1.5 pr-3 text-ink print:py-1">{m.descricao}</td>
                    <td className="py-1.5 pr-3 text-body print:py-1">{m.material_nome}</td>
                    <CelulaMedida chave={chaveMaterial(i)} calculada={medidaMaterial(m)} ed={ed} />
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            {rodapeMedidas}
          </Secao>
        )}

        {p.observacoes && (
          <Secao titulo="Observações">
            <p className="whitespace-pre-wrap text-[14px] text-ink">{p.observacoes}</p>
          </Secao>
        )}

        {impressao && (
          <Secao titulo="Conferência na oficina">
            <div className="grid grid-cols-3 gap-y-3 text-[13px]">
              {['Corte', 'Solda', 'Acabamento', 'Medidas conferidas', 'Acessórios separados', 'Embalado'].map((t) => (
                <span key={t} className="flex items-center gap-2">
                  <span className="inline-block h-4 w-4 border border-ink" /> {t}
                </span>
              ))}
            </div>
            <div className="mt-6 grid grid-cols-2 gap-8 text-[13px] text-muted print:mt-5">
              <span className="border-t border-ink pt-1">Responsável</span>
              <span className="border-t border-ink pt-1">Data</span>
            </div>
          </Secao>
        )}
    </>
  )

  // No papel: duas vias do mesmo pedido, cada uma na sua folha.
  // 1ª (sondagem): cliente, medidas e peças. 2ª (corte): dos insumos para baixo.
  if (impressao) {
    return (
      <div className="bg-card text-body">
        <Via p={p} via="Via da sondagem">{sondagem}</Via>
        <Via p={p} via="Via do corte" className="break-before-page">{corte}</Via>
      </div>
    )
  }

  return (
    <article className={cn('bg-card text-body', !impressao && 'rounded-lg border border-hair')}>
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 print:px-0 print:pb-2 print:pt-0">
        <div>
          <p className="text-[13px] text-muted">Claro Inox, ordem de produção</p>
          <h2 className="text-[20px] font-semibold text-ink">Pedido {p.numero}</h2>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-[13px]">
          <dt className="text-muted">Fechado em</dt>
          <dd className="tnum text-ink">{dataBR(diaLocal(p.criado_em))}</dd>
          <dt className="text-muted">Entrega</dt>
          <dd className={cn('tnum font-medium', p.data_entrega ? 'text-ink' : 'text-palha')}>
            {p.data_entrega ? dataBR(p.data_entrega) : 'sem data'}
          </dd>
        </dl>
      </header>

      {sondagem}
      {corte}
    </article>
  )
}
