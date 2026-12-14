import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { BaixaEstoque, Movimento } from '@/lib/types'
import { mensagemErro, useAoVivo } from './useAoVivo'

/** Baixa de estoque de um pedido: a ativa (se tiver), o histórico e as movimentações */
export function useBaixaPedido(pedidoId: number | null) {
  const [baixas, setBaixas] = useState<BaixaEstoque[]>([])
  const [movimentos, setMovimentos] = useState<Movimento[]>([])
  const [carregando, setCarregando] = useState(true)

  const carregar = useCallback(async () => {
    if (!pedidoId) return
    const [b, m] = await Promise.all([
      supabase.from('estoque_baixas').select('*').eq('pedido_id', pedidoId).order('feita_em', { ascending: false }),
      supabase
        .from('estoque_movimentos')
        .select('*, insumos(nome, unidade, por_compra, tipo, codigo)')
        .eq('pedido_id', pedidoId)
        .order('feito_em', { ascending: false })
        .order('id', { ascending: false }),
    ])
    // Antes do SQL da etapa 14 as tabelas/colunas não existem: fica vazio
    setBaixas(b.error ? [] : ((b.data ?? []) as BaixaEstoque[]))
    setMovimentos(
      m.error ? [] : ((m.data ?? []) as Movimento[]).map((x) => ({ ...x, quantidade: Number(x.quantidade), saldo_antes: Number(x.saldo_antes), saldo_depois: Number(x.saldo_depois) })),
    )
    setCarregando(false)
  }, [pedidoId])

  useEffect(() => {
    carregar()
  }, [carregar])
  useAoVivo(['estoque_baixas'], carregar, pedidoId ? `pedido_id=eq.${pedidoId}` : undefined, !!pedidoId)

  const ativa = baixas.find((b) => !b.estornada_em) ?? null

  const darBaixa = useCallback(
    async (itens: unknown[]) => {
      if (!pedidoId) return null
      const { data, error } = await supabase.rpc('baixar_estoque_pedido', { p_pedido: pedidoId, p_itens: itens })
      if (error) throw new Error(mensagemErro(error.message))
      await carregar()
      return data as { baixa: number; ja_tinha: boolean; itens: number; negativos: { nome: string; saldo: number; unidade: string }[] }
    },
    [pedidoId, carregar],
  )

  const desfazer = useCallback(async () => {
    if (!pedidoId) return
    const { error } = await supabase.rpc('desfazer_baixa', { p_pedido: pedidoId })
    if (error) throw new Error(mensagemErro(error.message))
    await carregar()
  }, [pedidoId, carregar])

  return { baixas, ativa, movimentos, carregando, recarregar: carregar, darBaixa, desfazer }
}
