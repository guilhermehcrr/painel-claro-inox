import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { Insumo, Movimento } from '@/lib/types'
import { emAlerta, ordenarInsumos } from '@/lib/estoque'
import { mensagemErro, useAoVivo } from './useAoVivo'

const numeros = (i: Insumo): Insumo => ({
  ...i,
  custo: Number(i.custo),
  saldo: Number(i.saldo),
  minimo: Number(i.minimo),
  por_compra: i.por_compra == null ? null : Number(i.por_compra),
  perda_pct: i.perda_pct == null ? null : Number(i.perda_pct),
})

export interface DadosInsumo {
  id?: number
  codigo: string
  nome: string
  tipo: Insumo['tipo']
  unidade: Insumo['unidade']
  por_compra: number | null
  custo: number
  minimo: number
  ativo: boolean
  observacao: string
  /** Só no cadastro: quanto tem hoje */
  saldo_inicial?: number | null
}

export interface ItemCompra {
  insumo: number
  /** Na unidade do insumo (metros, não barras) */
  quantidade: number
  /** R$ por unidade do insumo. Só conta para admin. */
  custo: number | null
}

/** Insumos do estoque, ao vivo. Usado no menu (alerta), no Início e na tela do estoque. */
export function useEstoque() {
  const [insumos, setInsumos] = useState<Insumo[]>([])
  const [perdaGeral, setPerdaGeral] = useState(0)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    const [{ data, error }, cfg] = await Promise.all([
      supabase.from('insumos').select('*').order('nome'),
      supabase.from('estoque_config').select('perda_pct').maybeSingle(),
    ])
    if (error) setErro(mensagemErro(error.message))
    else {
      setErro(null)
      setInsumos(ordenarInsumos(((data ?? []) as Insumo[]).map(numeros)))
    }
    // Antes de rodar o SQL da etapa 14 a tabela não existe: perda zero
    setPerdaGeral(Number((cfg.data as { perda_pct?: number } | null)?.perda_pct ?? 0))
    setCarregando(false)
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])
  useAoVivo(['insumos', 'estoque_config'], carregar)

  const salvarInsumo = useCallback(
    async (d: DadosInsumo) => {
      const { data, error } = await supabase.rpc('salvar_insumo', { p: d })
      if (error) throw new Error(mensagemErro(error.message))
      await carregar()
      return data as number
    },
    [carregar],
  )

  const registrarCompra = useCallback(
    async (itens: ItemCompra[], fornecedor: string, nota: string, observacao: string) => {
      const { data, error } = await supabase.rpc('registrar_entrada', {
        p_itens: itens,
        p_fornecedor: fornecedor.trim() || null,
        p_nota: nota.trim() || null,
        p_observacao: observacao.trim() || null,
      })
      if (error) throw new Error(mensagemErro(error.message))
      await carregar()
      return data as number
    },
    [carregar],
  )

  const registrarContagem = useCallback(
    async (itens: { insumo: number; contado: number }[], justificativa: string) => {
      const { data, error } = await supabase.rpc('registrar_contagem', { p_itens: itens, p_justificativa: justificativa.trim() })
      if (error) throw new Error(mensagemErro(error.message))
      await carregar()
      return data as { contados: number; com_diferenca: number }
    },
    [carregar],
  )

  /** Perda de corte: a geral e a de cada insumo (vazio = usa a geral). Só admin. */
  const salvarPerdas = useCallback(
    async (geral: number, itens: { insumo: number; perda_pct: number | null }[]) => {
      const { error } = await supabase.rpc('salvar_perdas', { p_geral: geral, p_itens: itens })
      if (error) throw new Error(mensagemErro(error.message))
      await carregar()
    },
    [carregar],
  )

  const alertas = insumos.filter(emAlerta)

  return { insumos, perdaGeral, carregando, erro, recarregar: carregar, alertas, salvarInsumo, registrarCompra, registrarContagem, salvarPerdas }
}

export type Estoque = ReturnType<typeof useEstoque>

/** Movimentações do estoque, mais recentes primeiro. Com insumo: só as dele. */
export function useMovimentos(insumoId?: number | null, limite = 300) {
  const [movimentos, setMovimentos] = useState<Movimento[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    const consulta = (campos: string) => {
      let q = supabase.from('estoque_movimentos').select(campos).order('feito_em', { ascending: false }).order('id', { ascending: false }).limit(limite)
      if (insumoId) q = q.eq('insumo_id', insumoId)
      return q
    }
    let { data, error } = await consulta('*, insumos(nome, unidade, por_compra, tipo, codigo), pedidos(numero)')
    // Sem o SQL da etapa 14 ainda não existe a ligação com o pedido: busca sem ela
    if (error) ({ data, error } = await consulta('*, insumos(nome, unidade, por_compra, tipo, codigo)'))
    if (error) setErro(mensagemErro(error.message))
    else {
      setErro(null)
      setMovimentos(
        ((data ?? []) as unknown as Movimento[]).map((m) => ({
          ...m,
          quantidade: Number(m.quantidade),
          saldo_antes: Number(m.saldo_antes),
          saldo_depois: Number(m.saldo_depois),
          custo_unitario: m.custo_unitario == null ? null : Number(m.custo_unitario),
          insumos: m.insumos ? { ...m.insumos, por_compra: m.insumos.por_compra == null ? null : Number(m.insumos.por_compra) } : null,
        })),
      )
    }
    setCarregando(false)
  }, [insumoId, limite])

  useEffect(() => {
    carregar()
  }, [carregar])
  useAoVivo(['estoque_movimentos'], carregar, insumoId ? `insumo_id=eq.${insumoId}` : undefined)

  return { movimentos, carregando, erro, recarregar: carregar }
}
