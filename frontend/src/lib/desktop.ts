/** What the desktop app adds to a normal browser. Missing there. See desktop/src/preload.ts. */
type Desktop = {
  /** Lets the user pick a folder on this PC. Null when they cancel. */
  chooseFolder: () => Promise<string | null>;
  /**
   * Makes a PDF of the invoice on screen and opens the customer's WhatsApp chat. "copied": the PDF is ready to paste.
   * "saved": it could not be copied, so its folder is open instead.
   */
  sendInvoice: (invoice: { number: string; phone: string; text: string }) => Promise<"copied" | "saved" | "failed">;
};

export const desktop = (): Desktop | undefined => (window as unknown as { toolledger?: Desktop }).toolledger;
