import type { Resource } from '../../packages/rules';
import { ART } from './assets';
import { el } from './dom';

/** A broken gear in three pieces; one lights up for each dev token held. */
export function gear(filled: number, size = 26): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '-12 -12 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('class', 'gear');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${Math.min(filled, 3)} of 3 gear pieces`);
  const point = (deg: number, r: number) => `${(r * Math.sin((deg * Math.PI) / 180)).toFixed(2)},${(-r * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`;
  // Outer rim with two teeth, then back along the hub.
  const rim = [[8, 8], [18, 8], [23, 11], [43, 11], [48, 8], [72, 8], [77, 11], [97, 11], [102, 8], [112, 8]];
  const shape = [...rim, [112, 3.5], [60, 3.5], [8, 3.5]];
  for (let part = 0; part < 3; part++) {
    const piece = document.createElementNS(ns, 'polygon');
    piece.setAttribute('points', shape.map(([deg, r]) => point(deg + part * 120, r)).join(' '));
    if (part < filled) piece.setAttribute('class', 'have');
    svg.append(piece);
  }
  return svg;
}

export function icon(resource: Resource, size = 24): HTMLElement {
  const img = el('img', { src: ART[resource], alt: '', width: size, height: size });
  img.style.objectFit = 'contain';
  return el('span', { className: 'icon' }, img);
}
