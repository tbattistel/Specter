import mermaid from 'mermaid';
import type { DiagramRenderer } from './index.js';

// A colourful dark theme matching theme.css.
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'base',
  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  themeVariables: {
    darkMode: true,
    background: '#151924',
    primaryColor: '#2a2350',
    primaryBorderColor: '#8b7cff',
    primaryTextColor: '#e6e8ef',
    secondaryColor: '#12324a',
    secondaryBorderColor: '#60a5fa',
    secondaryTextColor: '#e6e8ef',
    tertiaryColor: '#173d33',
    tertiaryBorderColor: '#2dd4bf',
    tertiaryTextColor: '#e6e8ef',
    lineColor: '#8f95a8',
    textColor: '#e6e8ef',
    mainBkg: '#2a2350',
    nodeBorder: '#8b7cff',
    clusterBkg: '#1c2130',
    clusterBorder: '#2a3042',
    edgeLabelBackground: '#151924',
    actorBkg: '#2a2350',
    actorBorder: '#8b7cff',
    actorTextColor: '#e6e8ef',
    signalColor: '#c4c8d4',
    signalTextColor: '#e6e8ef',
    noteBkgColor: '#3b3218',
    noteBorderColor: '#fbbf24',
    noteTextColor: '#f5e6b8',
    labelBoxBkgColor: '#1c2130',
    labelBoxBorderColor: '#8b7cff',
    labelTextColor: '#e6e8ef',
    loopTextColor: '#e6e8ef',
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
