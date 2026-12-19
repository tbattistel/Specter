import DOMPurify from 'dompurify';
import { Marked, type Tokens } from 'marked';
import { DIAGRAM_LANGS } from '../renderers/diagrams/index.js';

const md = new Marked({ gfm: true });
md.use({
  renderer: {
    code(token: Tokens.Code) {
      const lang = (token.lang ?? '').trim().split(/\s+/)[0] ?? '';
      if (!DIAGRAM_LANGS.has(lang)) return false;
      // A placeholder; renderDiagrams() draws it after the HTML is on the page.
      return `<div class="diagram" data-lang="${lang}" data-src="${encodeURIComponent(token.text)}"></div>`;
    },
  },
});

/**
 * Markdown to safe HTML (GFM: lists, tables, code). The output is sanitized, so plan
 * files can't run script in the page, which holds the server's access token.
 */
export function renderMarkdown(source: string): string {
  const html = md.parse(source, { async: false });
  return DOMPurify.sanitize(html, { ADD_ATTR: ['data-lang', 'data-src'] });
}
