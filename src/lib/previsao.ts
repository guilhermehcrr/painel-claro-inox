import type { Previsao } from './types'
import { diasEntre } from './datas'

export type SituacaoPrevisao = 'paga' | 'atrasada' | 'hoje' | 'parcial' | 'prevista' | 'sem_data'

/**
 * Situação de uma previsão no dia de hoje.
 * Pago parcial que já venceu continua "atrasada": ainda falta dinheiro.
 */
export function situacaoPrevisao(p: Previsao, hoje: string): SituacaoPrevisao {
  if (p.em_aberto <= 0.004) return 'paga'
  if (!p.vencimento) return 'sem_data'
  if (p.vencimento < hoje) return 'atrasada'
  if (p.vencimento === hoje) return 'hoje'
  return p.em_aberto < p.valor - 0.004 ? 'parcial' : 'prevista'
}

export const SITUACOES_PREVISAO: Record<SituacaoPrevisao, { nome: string; tom: 'ok' | 'warn' | 'palha' | 'indigo' | 'aco' }> = {
  paga: { nome: 'Pago', tom: 'ok' },
  atrasada: { nome: 'Atrasado', tom: 'warn' },
  hoje: { nome: 'Vence hoje', tom: 'palha' },
  parcial: { nome: 'Pago em parte', tom: 'indigo' },
  prevista: { nome: 'Previsto', tom: 'aco' },
  sem_data: { nome: 'Sem data', tom: 'aco' },
}

/** "vence em 3 dias", "venceu há 2 dias" */
export function quandoVence(vencimento: string | null, hoje: string) {
  if (!vencimento) return 'sem data'
  const d = diasEntre(hoje, vencimento)
  if (d === 0) return 'hoje'
  if (d === 1) return 'amanhã'
  if (d === -1) return 'ontem'
  return d > 0 ? `em ${d} dias` : `há ${-d} dias`
}

/** Em aberto e vencido (o que o Ramon precisa olhar) */
export const atrasada = (p: Previsao, hoje: string) => situacaoPrevisao(p, hoje) === 'atrasada'

export const numerosPrevisao = (p: Previsao): Previsao => ({
  ...p,
  valor: Number(p.valor),
  em_aberto: Number(p.em_aberto),
})
