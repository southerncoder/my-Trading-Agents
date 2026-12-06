import type { ElementType } from 'react'
import {
  Briefcase, Clock, Cloud, CloudRain, DoorOpen, Eye, Flag, GraduationCap, Lock, Pause, PiggyBank, Rocket, Scale, Shield, Sun, Target,
  TrendingDown, TrendingUp, TriangleAlert, Umbrella, Zap,
} from 'lucide-react'

const ICONS: Record<string, ElementType> = {
  clock: Clock, eye: Eye, door: DoorOpen, shield: Shield, scale: Scale, rocket: Rocket, umbrella: Umbrella, piggy_bank: PiggyBank,
  cap: GraduationCap, trend_up: TrendingUp, trend_down: TrendingDown, pause: Pause, flag: Flag, target: Target, alert: TriangleAlert,
  briefcase: Briefcase, lock: Lock, sun: Sun, cloud: Cloud, rain: CloudRain, bolt: Zap,
}

export const iconFor = (name: string): ElementType => ICONS[name] ?? GraduationCap
