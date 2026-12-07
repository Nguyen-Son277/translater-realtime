import { createElement } from 'react';
import { ArrowLeftRight, CircleHelp, Info, Mic, RefreshCw } from 'lucide-react';
const icons = { ArrowLeftRight, CircleHelp, Info, Mic, RefreshCw };
// Tags and properties are supplied exclusively by the Rust view module. Content is
// always a text child; no HTML strings are inserted into the page.
export function renderTree(node, key = 0, actions) {
  if (!Array.isArray(node)) return node;
  const [type, props, children] = node;
  const { action, ...element } = props;
  if (action) element.onClick = actions?.[action];
  return createElement(icons[type] || type, { ...element, key }, ...children.map((child, idx) => renderTree(child, idx, actions)));
}
