import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { ContaFixa, OrcamentoParaFechar, Previsao, Recebimento } from '@/lib/types'
import { numerosPrevisao } from '@/lib/previsao'
import { mensagemErro, useAoVivo } from './useAoVivo'
import { PEDIDOS_MUDARAM } from './usePedidos'

export interface DadosPrevisao {
  id?: number
  tipo: 'entrada' | 'saida'
  descricao: string
  valor: number
  vencimento: string
  categoria: number
}

export interface DadosContaFixa {
  id?: number
  tipo: 'entrada' | 'saida'
  descricao: string
  valor: number
  dia: number
  categoria: number
  inicio?: string
}

const erroRpc = (e: { message: string } | null) => {
  if (e) throw new Error(mensagemErro(e.message))
}

/**
 * Previsão do caixa (só admin): o que vai entrar e sair, com o que já foi pago.
 * Ao abrir, cria as previsões das contas fixas até o mês que vem.
 */
export function usePrevisoes(ligado = true) {
  const [previsoes, setPrevisoes] = useState<Previsao[]>([])
  const [contas, setContas] = useState<ContaFixa[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const gerou = useRef(false)

  const carregar = useCallback(async () => {
    if (!ligado) return
    if (!gerou.current) {
      gerou.current = true
      await supabase.rpc('gerar_previsoes_fixas')
    }
    const [p, c] = await Promise.all([
      supabase.from('v_previsoes').select('*').order('vencimento', { ascending: true, nullsFirst: false }),
      supabase.from('contas_fixas').select('*').order('ativa', { ascending: false }).order('dia'),
    ])
    const falha = p.error || c.error
    if (falha) setErro(mensagemErro(falha.message))
    else {
      setErro(null)
      setPrevisoes(((p.data ?? []) as Previsao[]).map(numerosPrevisao))
      setContas(((c.data ?? []) as ContaFixa[]).map((x) => ({ ...x, valor: Number(x.valor) })))
    }
    setCarregando(false)
  }, [ligado])

  useEffect(() => {
    carregar()
  }, [carregar])
  useAoVivo(['previsoes', 'contas_fixas', 'lancamentos', 'pedidos'], carregar, undefined, ligado)

  const pagar = useCallback(
    async (id: number, data: string, valor: number) => {
      const { error } = await supabase.rpc('pagar_previsao', { p_id: id, p_data: data, p_valor: valor })
      erroRpc(error)
      await carregar()
    },
    [carregar],
  )

  const desfazer = useCallback(
    async (id: number) => {
      const { error } = await supabase.rpc('desfazer_pagamento', { p_id: id })
      erroRpc(error)
      await carregar()
    },
    [carregar],
  )

  const salvarPrevisao = useCallback(
    async (d: DadosPrevisao) => {
      const { error } = await supabase.rpc('salvar_previsao', { p: d })
      erroRpc(error)
      await carregar()
    },
    [carregar],
  )

  const cancelarPrevisao = useCallback(
    async (id: number) => {
      const { error } = await supabase.rpc('cancelar_previsao', { p_id: id })
      erroRpc(error)
      await carregar()
    },
    [carregar],
  )

  const salvarConta = useCallback(
    async (d: DadosContaFixa) => {
      const { error } = await supabase.rpc('salvar_conta_fixa', { p: d })
      erroRpc(error)
      await carregar()
    },
    [carregar],
  )

  const desativarConta = useCallback(
    async (id: number) => {
      const { error } = await supabase.rpc('desativar_conta_fixa', { p_id: id })
      erroRpc(error)
      await carregar()
    },
    [carregar],
  )

  return { previsoes, contas, carregando, erro, recarregar: carregar, pagar, desfazer, salvarPrevisao, cancelarPrevisao, salvarConta, desativarConta }
}

export type Previsoes = ReturnType<typeof usePrevisoes>

/** Fecha o pedido: cria na Produção e põe os recebimentos na previsão */
export async function fecharPedido(orcamento: number, valor: number, recebimentos: Recebimento[], dataEntrega: string | null) {
  const { data, error } = await supabase.rpc('fechar_pedido', {
    p_orcamento: orcamento,
    p_valor: valor,
    p_recebimentos: recebimentos,
    p_data_entrega: dataEntrega,
  })
  erroRpc(error)
  // A tela do pedido abre logo em seguida: avisa a lista de pedidos para recarregar
  // já, sem esperar o tempo real (senão aparece "Pedido não encontrado" por um instante)
  window.dispatchEvent(new Event(PEDIDOS_MUDARAM))
  return data as { pedido: number; numero: string; avisado: boolean }
}

/** Último orçamento enviado do cliente que ainda não virou pedido (ou null) */
export async function orcamentoParaFechar(telefone: string) {
  const { data, error } = await supabase.rpc('orcamento_para_fechar', { p_telefone: telefone })
  erroRpc(error)
  return (data as OrcamentoParaFechar | null) ?? null
}

/** Quantos recebimentos e pagamentos previstos já venceram sem ser marcados (Início) */
export function useAtrasados(ligado: boolean) {
  const [itens, setItens] = useState<Previsao[]>([])
  const carregar = useCallback(async () => {
    if (!ligado) return
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
    const { data } = await supabase.from('v_previsoes').select('*').gt('em_aberto', 0).lt('vencimento', hoje)
    setItens(((data ?? []) as Previsao[]).map(numerosPrevisao))
  }, [ligado])
  useEffect(() => {
    carregar()
  }, [carregar])
  useAoVivo(['previsoes', 'lancamentos'], carregar, undefined, ligado)
  return itens
}
