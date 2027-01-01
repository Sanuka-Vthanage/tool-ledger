import { useLayoutEffect, useRef } from "react";

/** What a design starts from: none of the app's own styles. Its own come after these. */
const BASE = ":host { all: initial; display: block; flex: 1; print-color-adjust: exact; font-family: system-ui, sans-serif; font-size: 13px; line-height: 1.5; color: #171717; } body { margin: 0; }";

/**
 * An invoice from drawInvoice(), in a shadow root: its styles do not reach the app, nor the app's styles it. Not in an
 * iframe, which would be cut off at the end of the first page when it is printed.
 */
export function CustomInvoice({ drawn, className }: { drawn: HTMLElement; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!host.current) return;
    const shadow = host.current.shadowRoot ?? host.current.attachShadow({ mode: "open" });
    const base = Object.assign(document.createElement("style"), { textContent: BASE });
    shadow.replaceChildren(base, document.importNode(drawn, true));
  }, [drawn]);
  return <div ref={host} className={className} />;
}
