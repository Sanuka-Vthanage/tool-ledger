/** What the desktop app adds to a normal browser. Missing there. See desktop/src/preload.ts. */
type Desktop = {
  /** Lets the user pick a folder on this PC. Null when they cancel. */
  chooseFolder: () => Promise<string | null>;
};

export const desktop = (): Desktop | undefined => (window as unknown as { toolledger?: Desktop }).toolledger;
