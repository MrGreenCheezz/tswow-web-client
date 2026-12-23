/**
 * Owner, 09.12 ("Yes, hold it"): the curtain of a world entry stays up until the stock interface is up.
 *
 * The interface mount starts at the end of `enterWorld` and runs for seconds after the ground under the character has
 * answered. Released by the ground alone, the curtain left the player standing in a world with no interface, drawn in
 * jerks while the interface load ran ahead of the frames (12.19). Wow.exe keeps its loading screen until its interface
 * is loaded; so does this one, within a limit. A pure rule: `LoadingScreen.ts` asks it on every frame it polls.
 */

/**
 * The stock interface of the entry under way, as the curtain sees it. `none`: nothing to wait for — no entry is under
 * way, or the limit already let a curtain go while the mount ran on. `loading`: the entry's mount has not finished.
 * `up`: it mounted. `failed`: it did not, and the world is covered by «Интерфейс не загрузился» (the interface did not
 * load) instead.
 */
export type EntryInterface = "none" | "loading" | "up" | "failed";

/** What holds the curtain: the present conditions (ground, collision, lamps, soak), the interface alone, or nothing. */
export type CurtainVerdict = "ground" | "interface" | "release";

/**
 * How long the curtain waits for the interface once its own conditions hold. It protects against a mount that neither
 * finishes nor fails (a fetch that never answers, a VM step that never returns): that must not trap the player behind
 * the curtain; past the limit the world is shown as before the rule, without the interface.
 */
export const INTERFACE_WAIT_LIMIT_MS = 20_000;

/** The status line while the curtain waits for the interface alone. */
export const INTERFACE_WAIT_STATUS = "Загрузка интерфейса…";

/**
 * Whether the curtain may come down. `presentConditionsMet`: the curtain's own release test has passed (ground,
 * collision, lamps and the entry soak); `waitedMs`: the time since it first passed for this curtain.
 */
export function curtainVerdict(presentConditionsMet: boolean, entryInterface: EntryInterface, waitedMs: number): CurtainVerdict {
  if (!presentConditionsMet) return "ground";
  if (entryInterface === "loading" && waitedMs < INTERFACE_WAIT_LIMIT_MS) return "interface";
  return "release";
}

/** The status line a verdict asks for; undefined when the caller keeps its own (`ground`) or the curtain goes. */
export function curtainVerdictStatus(verdict: CurtainVerdict): string | undefined {
  return verdict === "interface" ? INTERFACE_WAIT_STATUS : undefined;
}
