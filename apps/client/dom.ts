type Child = Node | string | false | null | undefined;

/** Builds elements with text nodes only, so player names can never inject HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node: HTMLElementTagNameMap[K] = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children.filter((c): c is Node | string => Boolean(c)));
  return node;
}
export const button = (label: string, onclick: () => void, disabled = false, className = '') =>
  el('button', { type: 'button', onclick, disabled, className }, label);
export const select = <T extends string>(options: readonly T[], value: T, onchange: (v: T) => void, names?: Record<T, string>) => {
  const node = el('select', {}, ...options.map((o) => el('option', { value: o }, names?.[o] ?? o)));
  node.value = value;
  node.onchange = () => onchange(node.value as T);
  return node;
};
