import mermaid from 'mermaid';
import type { DiagramRenderer } from './index.js';

// Green "screen" colours matching theme.css: pale nodes, dark green ink and lines.
const ink = '#1f3119';
const line = '#3d5a2e';
const node = '#dde5c4';
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'base',
  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  themeVariables: {
    darkMode: false,
    background: '#c5d0a2',
    primaryColor: node,
    primaryBorderColor: ink,
    primaryTextColor: ink,
    secondaryColor: '#b3c08a',
    secondaryBorderColor: ink,
    secondaryTextColor: ink,
    tertiaryColor: '#e9eed8',
    tertiaryBorderColor: line,
    tertiaryTextColor: ink,
    lineColor: line,
    textColor: ink,
    mainBkg: node,
    nodeBorder: ink,
    clusterBkg: '#b8c48f',
    clusterBorder: line,
    edgeLabelBackground: '#c5d0a2',
    actorBkg: node,
    actorBorder: ink,
    actorTextColor: ink,
    signalColor: ink,
    signalTextColor: ink,
    noteBkgColor: '#ead9a6',
    noteBorderColor: '#8a5a00',
    noteTextColor: '#3d2a00',
    labelBoxBkgColor: node,
    labelBoxBorderColor: ink,
    labelTextColor: ink,
    loopTextColor: ink,
  },
});

let n = 0;

export const mermaidRenderer: DiagramRenderer = {
  async render(source) {
    // parse() throws for unknown diagram types and syntax errors.
    await mermaid.parse(source);
    const { svg } = await mermaid.render(`mermaid-${++n}`, source);
    return svg;
  },
};
