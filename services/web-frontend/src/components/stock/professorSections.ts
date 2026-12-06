import type { ElementType } from 'react'
import { BarChart3, Briefcase, Clock, GraduationCap, Scale, Shield, TrendingUp } from 'lucide-react'
import { timingTitle } from '../learn/glossary'
import type { EducationalReview } from '../../services/portfolio'

export type SectionId = 'summary' | 'timing' | 'figures' | 'buy_low' | 'risk' | 'portfolio' | 'trend'
export type TemplateName = 'GamePlanStrip' | 'PriceLadder' | 'TradingCards' | 'MythReality' | 'RiskGauge' | 'PortfolioLockers' | 'TrendWeather'
type Title = string | ((label: string | null | undefined) => string)

export interface ProfessorSection {
  id: SectionId
  /** The review field holding the Professor's words; null for the trend notes, which are computed from history. */
  reviewKey: keyof EducationalReview | null
  title: Title
  /** Heading on the pick detail page. */
  detailTitle: Title
  /** Inline label in the compact lists (Picks, Portfolio). */
  listLabel: string
  icon: ElementType
  template: TemplateName
}

/** The parts of the Professor's take, in slide order. */
export const PROFESSOR_SECTIONS: ProfessorSection[] = [
  { id: 'summary', reviewKey: 'summary', title: 'The game plan', detailTitle: 'In short', listLabel: 'Summary:', icon: GraduationCap, template: 'GamePlanStrip' },
  { id: 'timing', reviewKey: 'why_not_before_flag', title: timingTitle, detailTitle: timingTitle, listLabel: 'Why that timing?', icon: Clock, template: 'PriceLadder' },
  { id: 'figures', reviewKey: 'figures_explained', title: 'The figures, explained', detailTitle: 'What the numbers mean', listLabel: 'Figures explained:', icon: BarChart3, template: 'TradingCards' },
  { id: 'buy_low', reviewKey: 'buy_low_sell_high', title: 'Buy low, sell high?', detailTitle: 'Buy low, sell high?', listLabel: 'Buy low, sell high?', icon: Scale, template: 'MythReality' },
  { id: 'risk', reviewKey: 'risk_temperament', title: 'How risky is this?', detailTitle: 'How much risk this takes', listLabel: 'Risk temperament:', icon: Shield, template: 'RiskGauge' },
  { id: 'portfolio', reviewKey: 'portfolio_fit', title: 'Which portfolio it suits', detailTitle: 'Does it fit a portfolio?', listLabel: 'Portfolio fit:', icon: Briefcase, template: 'PortfolioLockers' },
  { id: 'trend', reviewKey: null, title: 'What the trend says', detailTitle: 'What the trend says', listLabel: 'Trend:', icon: TrendingUp, template: 'TrendWeather' },
]

export const titleOf = (t: Title, label: string | null | undefined): string => (typeof t === 'function' ? t(label) : t)

export type ReviewSection = ProfessorSection & { reviewKey: keyof EducationalReview }

/** Every part with the Professor's words behind it, summary first. */
export const REVIEW_SECTIONS = PROFESSOR_SECTIONS.filter((s): s is ReviewSection => s.reviewKey !== null)

/** The parts after the summary, which pages show as headings, tabs or accordions. */
export const BODY_SECTIONS = REVIEW_SECTIONS.filter((s) => s.id !== 'summary')
