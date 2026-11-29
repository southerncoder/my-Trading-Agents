import React from 'react';
import { useTheme } from '../contexts/ThemeContext';
import { ThemeName, themes } from '../themes';
import { DEFAULT_SETTINGS, FONTS, PRESETS, PresetId, TerminalColors, TerminalSettings, readability } from '../themes/terminal';

const layoutNames: Record<ThemeName, string> = {
  southerncoding: 'Southern Coding',
  paper: 'Paper CSS',
  material: 'Material Design',
  terminal: 'Terminal',
};

const COLOR_FIELDS: { key: keyof TerminalColors; label: string }[] = [
  { key: 'background', label: 'Background' },
  { key: 'text', label: 'Text' },
  { key: 'accent', label: 'Highlight' },
  { key: 'gain', label: 'Gain' },
  { key: 'loss', label: 'Loss' },
  { key: 'border', label: 'Lines' },
];

function TerminalSettingsPanel() {
  const { terminalSettings: s, setTerminalSettings } = useTheme();
  const change = (patch: Partial<TerminalSettings>) => setTerminalSettings({ ...s, ...patch });
  const check = readability(s);
  const row = 'flex items-center justify-between gap-2 text-sm';
  return (
    <fieldset className="mt-3 space-y-2 border-t pt-3" style={{ borderColor: 'var(--color-border)' }} aria-label="Terminal settings">
      <legend className="sr-only">Terminal settings</legend>
      <label className={row}>
        Colors
        <select
          className="input-field"
          value={s.preset}
          onChange={(e) => {
            const id = e.target.value as PresetId;
            if (id in PRESETS) change({ preset: id, colors: { ...PRESETS[id].colors } });
          }}
        >
          {s.preset === 'custom' && <option value="custom">Custom</option>}
          {(Object.keys(PRESETS) as PresetId[]).map((id) => (
            <option key={id} value={id}>{PRESETS[id].label}</option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        {COLOR_FIELDS.map((f) => (
          <label key={f.key} className={row}>
            {f.label}
            <input
              type="color"
              aria-label={`${f.label} color`}
              value={s.colors[f.key]}
              onChange={(e) => change({ preset: 'custom', colors: { ...s.colors, [f.key]: e.target.value } })}
              style={{ width: '2.5rem', height: '1.5rem', padding: 0 }}
            />
          </label>
        ))}
      </div>
      {!check.ok && (
        <p role="alert" className="text-xs" style={{ color: 'var(--color-bear)' }}>
          Text and background are too close to read comfortably (contrast {check.ratio.toFixed(1)}, aim for 4.5 or more).
        </p>
      )}
      <label className={row}>
        Font
        <select className="input-field" value={s.font} onChange={(e) => change({ font: e.target.value })}>
          {FONTS.map((f) => (
            <option key={f.id} value={f.id}>{f.label}</option>
          ))}
          <option value="custom">Another font on this computer</option>
        </select>
      </label>
      {s.font === 'custom' && (
        <label className={row}>
          Font name
          <input
            className="input-field"
            value={s.customFont}
            maxLength={40}
            placeholder="Cascadia Code"
            spellCheck={false}
            onChange={(e) => change({ customFont: e.target.value.replace(/[^A-Za-z0-9 .-]/g, '') })}
          />
        </label>
      )}
      <label className={row}>
        Size {s.fontSize}px
        <input type="range" min={11} max={16} step={1} value={s.fontSize} onChange={(e) => change({ fontSize: Number(e.target.value) })} />
      </label>
      <label className={row}>
        Spacing
        <select className="input-field" value={s.density} onChange={(e) => change({ density: e.target.value as TerminalSettings['density'] })}>
          <option value="compact">Compact</option>
          <option value="normal">Normal</option>
          <option value="roomy">Roomy</option>
        </select>
      </label>
      <button type="button" className="text-sm underline" onClick={() => setTerminalSettings({ ...DEFAULT_SETTINGS, colors: { ...DEFAULT_SETTINGS.colors } })}>
        Reset to amber on black
      </button>
    </fieldset>
  );
};

const swatch = (name: ThemeName) => {
  const c = themes[name].colors;
  return { background: c.background, borderColor: c.border, dot: c.primary };
};

export const ThemeSelector: React.FC = () => {
  const { themeName, setTheme, availableThemes } = useTheme();

  return (
    <div className="theme-selector">
      <ul role="radiogroup" aria-label="Layout" className="space-y-1">
        {availableThemes.map((name) => {
          const on = themeName === name;
          const sw = swatch(name);
          return (
            <li key={name}>
              <button
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setTheme(name)}
                className="flex w-full items-center gap-3 px-2 py-2 text-left text-sm"
                style={{
                  border: `1px solid ${on ? 'var(--color-primary)' : 'transparent'}`,
                  background: on ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent',
                  fontWeight: on ? 700 : 400,
                  color: 'var(--color-text-primary)',
                  borderRadius: '0.5rem',
                }}
              >
                <span
                  aria-hidden="true"
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '1.75rem', height: '1.25rem', background: sw.background, border: `1px solid ${sw.borderColor}`, borderRadius: '0.25rem', flexShrink: 0 }}
                >
                  <span style={{ width: '0.5rem', height: '0.5rem', borderRadius: '50%', background: sw.dot }} />
                </span>
                <span className="flex-1">{layoutNames[name]}</span>
                {on && <span aria-hidden="true">&#10003;</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {themeName === 'terminal' && <TerminalSettingsPanel />}
    </div>
  );
};
