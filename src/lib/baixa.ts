import type { Insumo, LinhaTecnica, Pedido, Produto, UnidadeInsumo, Variacao } from './types'
import { UNIDADES } from './estoque'
import { tentarFormula, type Medidas } from './formula'
import { nomePeca } from './orcamento'

/**
 * Baixa do estoque pelo pedido: lê as medidas e as peças do pedido, acha cada
 * peça em Produtos pelo código do orçamento e calcula a lista técnica.
 *
 *   suporte  -> variação "suporte_apoio_2030" (ou suporte_fixo)
 *   grelhas, espetos, giratório -> o código da peça (grelha_uruguaia_meia...)
 *
 * A mesma conta serve para a ordem de produção (o que cortar) e para a baixa
 * (o que sai do estoque, já com a perda de corte).
 */

/** Uma parte de uma peça: "Torres (2x altura)" do suporte, 700 mm de tubo 20x30 */
export interface ParteConsumo {
  linha: number
  descricao: string
  insumo_id: number
  insumo?: Insumo
  /** Valor da fórmula para UMA peça, na unidade da receita (mm, mm², kg, un) */
  porPeca: number
}

/** Uma peça do pedido com as partes da lista técnica */
export interface PecaConsumo {
  codigo: string
  nome: string
  quantidade: number
  partes: ParteConsumo[]
}

/** O total de um insumo no pedido, na unidade do estoque */
export interface ItemBaixa {
  insumo_id: number
  insumo?: Insumo
  /** Sem a perda */
  base: number
  perda_pct: number
  /** Com a perda: é o que sai do estoque */
  quantidade: number
  /** Falta no estoque para este pedido (0 = tem) */
  falta: number
}

export interface Consumo {
  pecas: PecaConsumo[]
  itens: ItemBaixa[]
  /** Peças sem cadastro, sem lista técnica ou com fórmula quebrada */
  avisos: string[]
  /** O pedido não tem as medidas (pedido lançado à mão, sem orçamento) */
  semMedidas: boolean
}

export interface DadosBaixa {
  produtos: Produto[]
  variacoes: Variacao[]
  linhas: LinhaTecnica[]
  insumos: Insumo[]
  perdaGeral: number
}

const arred = (v: number, casas = 4) => Math.round(v * 10 ** casas) / 10 ** casas

/** Código do suporte no cadastro, a partir do modelo e do perfil do orçamento */
export function codigoSuporte(modelo: string | undefined, perfil: string | undefined) {
  if (modelo === 'fixo') return 'suporte_fixo'
  return `suporte_apoio_${(perfil || '2030').toLowerCase()}`
}

/** Perda do insumo: a dele, ou a geral. Peça contada em unidade não tem perda de corte. */
export function perdaDo(insumo: Insumo | undefined, perdaGeral: number) {
  if (insumo?.perda_pct != null) return Number(insumo.perda_pct)
  return insumo?.unidade === 'un' ? 0 : perdaGeral
}

export function consumoDoPedido(p: Pick<Pedido, 'detalhe'>, d: DadosBaixa): Consumo {
  const e = p.detalhe?.entrada
  if (!e || !Number(e.X) || !Number(e.Y)) return { pecas: [], itens: [], avisos: [], semMedidas: true }

  const medidas: Medidas = { X: Number(e.X), Y: Number(e.Y), A: Number(e.altura ?? 350), N: Number(e.niveis ?? 3) }
  const q = Math.max(1, Number(e.quantidade) || 1)
  const nomeSuporte = e.modelo === 'fixo' ? 'Suporte fixo' : 'Suporte flutuante (apoio)'

  const pedidas: { codigo: string; nome: string; quantidade: number }[] = [
    { codigo: codigoSuporte(e.modelo, e.perfil), nome: nomeSuporte, quantidade: q },
    ...(Array.isArray(e.itens) ? e.itens : [])
      .filter((i) => i && i.tipo && Number(i.qtd) > 0)
      .map((i) => ({ codigo: i.tipo, nome: nomePeca(i.tipo), quantidade: Number(i.qtd) * q })),
  ]

  const avisos: string[] = []
  const pecas: PecaConsumo[] = []
  const minus = (s: string | null | undefined) => String(s ?? '').toLowerCase()

  for (const pd of pedidas) {
    const variacao = d.variacoes.find((v) => minus(v.codigo) === minus(pd.codigo))
    const produto = variacao
      ? d.produtos.find((x) => x.id === variacao.produto_id)
      : d.produtos.find((x) => minus(x.codigo) === minus(pd.codigo))
    if (!produto) {
      avisos.push(`${pd.nome}: não está cadastrado em Produtos, então não sai do estoque.`)
      continue
    }
    const nome = variacao && pd.codigo.startsWith('suporte') ? `Suporte ${variacao.nome}` : pd.nome
    const linhas = d.linhas
      .filter((l) => l.produto_id === produto.id)
      .filter((l) => l.variacoes.length === 0 || (variacao != null && l.variacoes.includes(variacao.id)))
      .sort((a, b) => a.ordem - b.ordem || a.id - b.id)
    if (!linhas.length) {
      avisos.push(`${nome}: sem lista técnica em Produtos, então não sai do estoque.`)
      continue
    }
    const partes: ParteConsumo[] = []
    for (const l of linhas) {
      const r = tentarFormula(l.formula, medidas)
      if (r.erro != null) {
        avisos.push(`${nome}, ${l.descricao}: a fórmula tem um erro (${r.erro}).`)
        continue
      }
      if (!(r.valor! > 0)) continue
      partes.push({ linha: l.id, descricao: l.descricao, insumo_id: l.insumo_id, insumo: d.insumos.find((i) => i.id === l.insumo_id), porPeca: r.valor! })
    }
    pecas.push({ codigo: pd.codigo, nome, quantidade: pd.quantidade, partes })
  }

  // Total por insumo, na unidade do estoque, com a perda
  const soma = new Map<number, number>()
  for (const pc of pecas) {
    for (const pt of pc.partes) {
      const fator = pt.insumo ? UNIDADES[pt.insumo.unidade].fator : 1
      soma.set(pt.insumo_id, (soma.get(pt.insumo_id) ?? 0) + (pt.porPeca * pc.quantidade) / fator)
    }
  }
  const itens: ItemBaixa[] = [...soma.entries()].map(([insumo_id, base]) => {
    const insumo = d.insumos.find((i) => i.id === insumo_id)
    const perda_pct = perdaDo(insumo, d.perdaGeral)
    const quantidade = arred(base * (1 + perda_pct / 100))
    const saldo = insumo?.saldo ?? 0
    return { insumo_id, insumo, base: arred(base), perda_pct, quantidade, falta: arred(Math.max(0, quantidade - saldo)) }
  })
  itens.sort((a, b) => (a.insumo?.nome ?? '').localeCompare(b.insumo?.nome ?? '', 'pt-BR', { numeric: true }))

  return { pecas, itens, avisos, semMedidas: false }
}

/** O que vai para o banco na baixa (o RPC soma por insumo de novo, por segurança) */
export function itensParaBaixa(c: Consumo) {
  return c.itens.map((i) => ({
    insumo: i.insumo_id,
    nome: i.insumo?.nome ?? null,
    base: i.base,
    perda_pct: i.perda_pct,
    quantidade: i.quantidade,
  }))
}

/** Quantidade de uma parte, para a folha do corte: "700 mm", "2 un", "0,12 m²" */
export function medidaParte(valor: number, unidade: UnidadeInsumo | undefined) {
  const v = Number(valor)
  if (unidade === 'm2') return `${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} m²`
  if (unidade === 'kg') return `${v.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} kg`
  if (unidade === 'un' || unidade == null) return `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} un`
  return `${Math.round(v).toLocaleString('pt-BR')} mm`
}
