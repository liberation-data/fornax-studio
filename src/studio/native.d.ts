/** What the desktop app's preload lends the page (preload.cjs); absent in a browser. */
interface StudioNative {
  readonly platform: string
  /** Shows a file the studio made in the system's file manager. */
  showFile(file: string): void
  /** The app's menu bar, for desk's MenuBar to put the page's menus in. */
  readonly menus?: import('@liberation-data/desk/react').MenuHost
  /** Tells the app the theme the page has (Desk's scheme and theme.ts's palette and wall, App.tsx), for its own chrome and its next start. */
  setTheme?(theme: { mode: string; palette: string; wall: string }): void
  /** What is running (about.cjs), the home folder shortened. */
  about?(): Promise<import('./aboutText').AboutFacts | null>
  /** The log, for the Logs window (log.cjs): tokens taken out, and no file but its own. */
  readonly logs?: import('./logLines').LogsNative
  /** Whether a Hugging Face token is kept (and whether this system has a keychain to keep one); never the token. */
  hubToken(): Promise<{ set: boolean; usable: boolean } | null>
  /** Keeps the token in the keychain and gives it to the backend; null or blank clears it. */
  saveHubToken(token: string | null): Promise<{ set: boolean; usable: boolean } | null>
  /**
   * With the server in the backend, whether other apps have a key the server takes, and the launcher's line about it;
   * null before such a start. Never the key.
   */
  serverKey?(): Promise<{ usable: boolean; says: string } | null>
  /** Puts that key on the clipboard: whether it did. */
  copyServerKey?(): Promise<boolean>
  /** Settings → Server's choice (server-choice.cjs): what is chosen, the engine running, who chose it, and the hold. */
  serverChoice?(): Promise<import('./ServerChoice').ServerChoiceState | null>
  /** Saves the choice and starts the backend again with it; null when the app refused or couldn't save. */
  saveServerChoice?(choice: import('./ServerChoice').Choice): Promise<import('./ServerChoice').ServerChoiceState | null>
  /** Before Stop server: the backend started again off the shared server, so nothing it is asked starts it again. */
  holdShared?(): Promise<import('./ServerChoice').ServerChoiceState | null>
  /** Start server: the backend started again on the shared server, which it joins, or starts. */
  resumeShared?(): Promise<import('./ServerChoice').ServerChoiceState | null>
}

interface Window {
  studioNative?: StudioNative
}
