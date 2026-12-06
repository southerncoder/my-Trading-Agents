import type { ComponentType } from 'react'
import type { SectionId, TemplateName } from '../professorSections'
import { GamePlanStrip } from './GamePlanStrip'
import { MythReality } from './MythReality'
import { PortfolioLockers } from './PortfolioLockers'
import { PriceLadder } from './PriceLadder'
import { RiskGauge } from './RiskGauge'
import { TradingCards } from './TradingCards'
import { TrendWeather } from './TrendWeather'
import type { SlideData } from './parts'
import type { Specs } from './spec'

export const TEMPLATES: Record<TemplateName, ComponentType<{ spec: never; data: SlideData }>> = {
  GamePlanStrip, PriceLadder, TradingCards, MythReality, RiskGauge, PortfolioLockers, TrendWeather,
}

export type Slide = { [K in SectionId]: { id: K; spec: Specs[K] } }[SectionId]
