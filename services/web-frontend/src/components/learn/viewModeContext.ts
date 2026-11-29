import { createContext, useContext } from 'react'
import type { ViewMode } from './viewMode'

export const ViewModeContext = createContext<{ mode: ViewMode; setMode: (m: ViewMode) => void }>({ mode: 'learning', setMode: () => {} })
export const useViewMode = () => useContext(ViewModeContext)
