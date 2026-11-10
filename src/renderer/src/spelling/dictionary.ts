/**
 * The bundled en-US Hunspell dictionary (npm `dictionary-en`, licence MIT AND BSD — see
 * node_modules/dictionary-en/license). Loaded with a dynamic import so it is a separate chunk that is
 * only fetched when spelling starts. The package's `exports` map hides the raw files, so they are
 * referenced by path.
 */
import aff from '../../../../node_modules/dictionary-en/index.aff?raw'
import dic from '../../../../node_modules/dictionary-en/index.dic?raw'

export const EN_US = { aff, dic }
