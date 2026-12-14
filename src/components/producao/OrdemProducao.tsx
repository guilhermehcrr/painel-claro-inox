import type { Pedido } from '@/lib/types'
import { medidaParte, type Consumo } from '@/lib/baixa'
import { numero, qtd as qtdEstoque } from '@/lib/estoque'
import { dataBR, diaLocal } from '@/lib/datas'
import { telefoneBonito } from '@/lib/format'
import { cn } from '@/lib/utils'

/** mm -> "80,5 cm" */
const cm = (mm: number | null | undefined) =>
  mm == null || !Number.isFinite(Number(mm)) ? '—' : `${String(Math.round(Number(mm)) / 10).replace('.', ',')} cm`

const mmTexto = (mm: number | null | undefined) =>
  mm == null ? '' : `${Math.round(Number(mm)).toLocaleString('pt-BR')} mm`

function Secao({ titulo, children, className }: { titulo: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('break-inside-avoid border-t border-hair px-5 py-4 print:px-0 print:py-2.5', className)}>
      <h3 className="mb-2.5 text-[13px] font-semibold text-muted">{titulo}</h3>
      {children}
    </section>
  )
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
function InsumosDaLista({ c }: { c: Consumo }) {
  const perdas = [...new Set(c.itens.map((i) => i.perda_pct))]
  return (
    <>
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
                <td className="tnum whitespace-nowrap py-1.5 text-right font-mono text-ink print:py-[3px]">
                  {medidaParte(pt.porPeca, pt.insumo?.unidade)}
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      {c.itens.length > 0 && (
        <div className="mt-3 break-inside-avoid rounded-md bg-paper px-3 py-2 text-[13px] print:mt-1.5 print:border print:border-hair print:bg-transparent print:py-1.5 print:text-[11.5px]">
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

export function OrdemProducao({ p, impressao, consumo }: { p: Pedido; impressao?: boolean; consumo?: Consumo | null }) {
  const e = p.detalhe?.entrada
  const qtd = Number(e?.quantidade ?? p.resumo?.quantidade) || 1
  const modelo = (e?.modelo ?? p.resumo?.modelo) === 'apoio' ? 'Flutuante (apoio)' : 'Fixo'
  const pecas = p.detalhe?.pecas ?? []
  const materiais = Array.isArray(p.detalhe?.materiais) ? p.detalhe!.materiais : []
  const temExternas = p.a_mm || p.b_mm || p.c_mm
  // Com a lista técnica do estoque cobrindo o pedido, os insumos vêm dela (a mesma
  // conta da baixa). Sem cadastro, fica a conta antiga que veio do orçamento.
  const usaLista = !!consumo && !consumo.semMedidas && consumo.pecas.some((pc) => pc.partes.length > 0)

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
    </>
  )

  const corte = (
    <>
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

        {usaLista && consumo && (
          <Secao titulo="Insumos">
            <InsumosDaLista c={consumo} />
          </Secao>
        )}

        {!usaLista && materiais.length > 0 && (
          <Secao titulo={qtd > 1 ? `Insumos de 1 suporte (multiplicar por ${qtd})` : 'Insumos'}>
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
                    <td className="tnum whitespace-nowrap py-1.5 text-right font-mono text-ink print:py-1">
                      {m.mm != null ? mmTexto(m.mm) : m.unidades != null ? `${m.unidades} un` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
  // 1ª (sondagem): do número do pedido até as medidas. 2ª (corte): das peças para baixo.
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
