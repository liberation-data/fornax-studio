'use client'

import { RadioGroup } from '@liberation-data/desk/react'
import { useState } from 'react'
import { chooseTheme, readTheme } from './theme'
import type { Theme } from './theme'

/** The Settings window. Each choice applies at once and is kept. */
export function Settings() {
  const [theme, setTheme] = useState<Theme>(() => readTheme())
  const choose = (next: Partial<Theme>) => {
    const chosen = { ...theme, ...next }
    setTheme(chosen)
    chooseTheme(chosen)
  }
  return (
    <div className="studio-settings">
      <RadioGroup
        label="Appearance"
        value={theme.mode}
        onChange={mode => choose({ mode })}
        options={[
          { value: 'system', label: 'Follow the system' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ]}
      />
      <RadioGroup
        label="Colours"
        value={theme.palette}
        onChange={palette => choose({ palette })}
        options={[
          { value: 'fornax', label: 'Fornax', description: 'Fired clay, ember and soot' },
          { value: 'neutral', label: 'Neutral', description: 'Greys and a blue' },
        ]}
      />
    </div>
  )
}
