/** Design > Themes and the Page Borders button. */
import type { JSX } from 'react'
import { Frame, Palette, SwatchBook, Type } from 'lucide-react'
import { isEnabled } from '@renderer/commands/registry'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'
import { RButton, RDropdown, RStack } from '../controls'
import { ThemeColorsPopup, ThemeFontsPopup, ThemesPopup } from '../visualGalleries'

const on = () => isEnabled('design.customColors')
export const ThemesGroup = (): JSX.Element => <RGroup label="Themes" icon={SwatchBook} priority={-1} compact>
  <RDropdown icon={SwatchBook} label="Themes" large enabled={on} popup={() => <ThemesPopup />} />
  <RStack>
    <RDropdown icon={Palette} label="Colors" title="Theme Colors" showLabel enabled={on} popup={() => <ThemeColorsPopup />} />
    <RDropdown icon={Type} label="Fonts" title="Theme Fonts" showLabel enabled={on} popup={() => <ThemeFontsPopup />} />
  </RStack>
</RGroup>
export const PageBordersButton = (): JSX.Element => <RButton icon={Frame} label="Page Borders" command="design.pageBorders" large />
