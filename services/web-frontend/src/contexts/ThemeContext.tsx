import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { LIGHT_TONES, Theme, ThemeName, getTheme } from '../themes';
import { TerminalSettings, contrastRatio, parseSettings, terminalTheme } from '../themes/terminal';

interface ThemeContextType {
  theme: Theme;
  themeName: ThemeName;
  setTheme: (themeName: ThemeName) => void;
  availableThemes: ThemeName[];
  terminalSettings: TerminalSettings;
  setTerminalSettings: (s: TerminalSettings) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

interface ThemeProviderProps {
  children: ReactNode;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({ children }) => {
  const [themeName, setThemeName] = useState<ThemeName>(() => {
    const saved = localStorage.getItem('trading-agents-theme');
    return (saved as ThemeName) || 'material';
  });

  const [terminalSettings, setTerminalState] = useState<TerminalSettings>(() => parseSettings(localStorage.getItem('trading-agents-terminal')));
  const setTerminalSettings = (s: TerminalSettings) => {
    setTerminalState(s);
    localStorage.setItem('trading-agents-terminal', JSON.stringify(s));
  };

  const theme = themeName === 'terminal' ? terminalTheme(terminalSettings) : getTheme(themeName);
  const availableThemes: ThemeName[] = ['southerncoding', 'paper', 'material', 'terminal'];

  const setTheme = (newThemeName: ThemeName) => {
    setThemeName(newThemeName);
    localStorage.setItem('trading-agents-theme', newThemeName);
  };

  // Apply theme CSS variables to document root
  useEffect(() => {
    const root = document.documentElement;
    
    // Set CSS custom properties
    root.style.setProperty('--color-primary', theme.colors.primary);
    root.style.setProperty('--color-secondary', theme.colors.secondary);
    root.style.setProperty('--color-accent', theme.colors.accent);
    root.style.setProperty('--color-background', theme.colors.background);
    root.style.setProperty('--color-surface', theme.colors.surface);
    root.style.setProperty('--color-text-primary', theme.colors.text.primary);
    root.style.setProperty('--color-text-secondary', theme.colors.text.secondary);
    root.style.setProperty('--color-text-muted', theme.colors.text.muted);
    root.style.setProperty('--color-bull', theme.colors.bull);
    root.style.setProperty('--color-bear', theme.colors.bear);
    root.style.setProperty('--color-neutral', theme.colors.neutral);
    root.style.setProperty('--color-border', theme.colors.border);
    // Charts pick their light or dark color steps from this (see --viz-* in index.css).
    const dark = theme.name === 'terminal' ? contrastRatio(terminalSettings.colors.background, '#000000') < contrastRatio(terminalSettings.colors.background, '#ffffff') : theme.name === 'southerncoding';
    root.dataset.mode = dark ? 'dark' : 'light';
    // Gains and losses drawn with the shared tone colors follow the Terminal's own gain and loss colors.
    if (theme.name === 'terminal') {
      root.style.setProperty('--tone-good', theme.colors.bull);
      root.style.setProperty('--tone-bad', theme.colors.bear);
      root.style.setProperty('--terminal-font-size', `${terminalSettings.fontSize}px`);
      root.dataset.density = terminalSettings.density;
      // Charts draw in the Terminal palette: highlight, cyan, gain, loss.
      root.style.setProperty('--viz-1', theme.colors.primary);
      root.style.setProperty('--viz-2', '#5CC8FF');
      root.style.setProperty('--viz-3', theme.colors.bull);
      root.style.setProperty('--viz-4', theme.colors.bear);
      root.style.setProperty('--viz-surface', theme.colors.background);
      root.style.setProperty('--viz-grid', theme.colors.border);
    } else {
      // Light pages get darker gain and loss colours; dark ones keep the shared defaults from index.css.
      if (dark) {
        root.style.removeProperty('--tone-good');
        root.style.removeProperty('--tone-bad');
      } else {
        root.style.setProperty('--tone-good', LIGHT_TONES.good);
        root.style.setProperty('--tone-bad', LIGHT_TONES.bad);
      }
      root.style.removeProperty('--terminal-font-size');
      delete root.dataset.density;
      for (const v of ['--viz-1', '--viz-2', '--viz-3', '--viz-4', '--viz-surface', '--viz-grid']) root.style.removeProperty(v);
    }
    root.style.setProperty('--color-shadow', theme.colors.shadow);
    
    root.style.setProperty('--font-primary', theme.fonts.primary);
    root.style.setProperty('--font-secondary', theme.fonts.secondary);
    root.style.setProperty('--font-mono', theme.fonts.mono);
    
    root.style.setProperty('--spacing-xs', theme.spacing.xs);
    root.style.setProperty('--spacing-sm', theme.spacing.sm);
    root.style.setProperty('--spacing-md', theme.spacing.md);
    root.style.setProperty('--spacing-lg', theme.spacing.lg);
    root.style.setProperty('--spacing-xl', theme.spacing.xl);
    
    root.style.setProperty('--border-radius-sm', theme.borderRadius.sm);
    root.style.setProperty('--border-radius-md', theme.borderRadius.md);
    root.style.setProperty('--border-radius-lg', theme.borderRadius.lg);
    
    root.style.setProperty('--shadow-sm', theme.shadows.sm);
    root.style.setProperty('--shadow-md', theme.shadows.md);
    root.style.setProperty('--shadow-lg', theme.shadows.lg);

    // Set theme class on body
    document.body.className = `theme-${themeName}`;
  }, [theme, themeName, terminalSettings]);

  return (
    <ThemeContext.Provider value={{ theme, themeName, setTheme, availableThemes, terminalSettings, setTerminalSettings }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};