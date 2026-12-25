import type { Resource } from '../../packages/rules';
import { ART } from './assets';
import { el } from './dom';

export function icon(resource: Resource, size = 24): HTMLElement {
  const img = el('img', { src: ART[resource], alt: '', width: size, height: size });
  img.style.objectFit = 'contain';
  return el('span', { className: 'icon' }, img);
}
