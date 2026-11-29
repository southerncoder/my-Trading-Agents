import { useCallback, useMemo, useState } from 'react'
import { ViewModeContext } from './viewModeContext'
import { readMode, writeMode, type ViewMode } from './viewMode'

function store(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function ViewModeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ViewMode>(() => readMode(store()))
  const setMode = useCallback((m: ViewMode) => {
    writeMode(store(), m)
    setModeState(m)
  }, [])
  const value = useMemo(() => ({ mode, setMode }), [mode, setMode])
  return <ViewModeContext.Provider value={value}>{children}</ViewModeContext.Provider>
}
