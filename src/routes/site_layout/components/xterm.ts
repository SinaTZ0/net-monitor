/*===== xterm.js =====*/
// Loaded only in the browser, when the first terminal opens (`terminal-view.tsx` imports this module dynamically): it
// touches the DOM as it loads, and most pages never need it.
import "@xterm/xterm/css/xterm.css";

export { Terminal } from "@xterm/xterm";
export { FitAddon } from "@xterm/addon-fit";
