/** A row of round swatches for choosing a player colour. */
import { PLAYER_COLOURS, cssColour } from '../../packages/rules';
import { button, el } from './dom';

export function colourPicker(label: string, chosen: number, pick: (colour: number) => void, taken: number[] = []) {
  return el('fieldset', { className: 'swatches' }, el('legend', {}, label), ...PLAYER_COLOURS.map(([name], colour) => {
    const swatch = button('', () => pick(colour), taken.includes(colour), 'swatch');
    swatch.style.background = cssColour(colour);
    swatch.title = taken.includes(colour) ? `${name} (taken)` : name;
    swatch.setAttribute('aria-label', swatch.title);
    swatch.setAttribute('aria-pressed', String(colour === chosen));
    return swatch;
  }));
}
