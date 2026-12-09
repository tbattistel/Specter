/**
 * Diagram renderers, keyed by the code block language (```mermaid). Each renderer is
 * loaded only when a page has a diagram of its kind, so heavy libraries stay out of the
 * main bundle. Add a renderer here to support another diagram language.
 */
export interface DiagramRenderer {
  /** Render `source` into an SVG string; throw if the source can't be rendered. */
  render(source: string): Promise<string>;
}

const registry: Record<string, () => Promise<DiagramRenderer>> = {
  mermaid: () => import('./mermaid.js').then((m) => m.mermaidRenderer),
};

export const DIAGRAM_LANGS = new Set(Object.keys(registry));

/** Rendered SVG by language + source, so live updates don't redraw unchanged diagrams. */
const cache = new Map<string, Promise<string>>();

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Render every diagram placeholder (made by the markdown renderer) inside `root`. */
export async function renderDiagrams(root: HTMLElement): Promise<void> {
  const els = root.querySelectorAll<HTMLElement>('.diagram[data-lang]:not([data-rendered])');
  await Promise.all(
    [...els].map(async (el) => {
      const lang = el.dataset.lang ?? '';
      const source = decodeURIComponent(el.dataset.src ?? '');
      el.dataset.rendered = 'pending';
      const key = `${lang}\n${source}`;
      if (!cache.has(key)) {
        const load = registry[lang];
        cache.set(key, load ? load().then((r) => r.render(source)) : Promise.reject(new Error()));
      }
      try {
        el.innerHTML = await cache.get(key)!;
        el.dataset.rendered = 'ok';
      } catch {
        cache.delete(key);
        el.innerHTML = `<p class="diagram-note">This diagram couldn't be drawn (unknown or invalid diagram type), so here is its source:</p><pre><code>${escapeHtml(source)}</code></pre>`;
        el.dataset.rendered = 'source';
      }
    }),
  );
}
