import { DiceRoll } from "@dice-roller/rpg-dice-roller";
import type { Roller, RollOutcome } from "./types";

/** Full dice notation via rpg-dice-roller. The default everywhere outside tests. */
export const diceRoller: Roller = {
  roll(formula: string): RollOutcome {
    const r = new DiceRoll(formula);
    return { total: r.total, output: r.output };
  },
};

/**
 * Deterministic roller for tests and reproducible output. Supports sums of
 * `NdM` and constants (`3d6`, `1d20+2`, `2d4-1`), which is all tables use.
 */
export function seededRoller(seed: number): Roller {
  let state = seed >>> 0 || 1;
  const next = () => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    roll(formula: string): RollOutcome {
      const terms = formula.replace(/\s+/g, "").match(/[+-]?[^+-]+/g);
      if (!terms) throw new Error(`Invalid dice formula: ${formula}`);
      let total = 0;
      const parts: string[] = [];
      for (const term of terms) {
        const sign = term.startsWith("-") ? -1 : 1;
        const body = term.replace(/^[+-]/, "");
        const dice = body.match(/^(\d*)d(\d+)$/i);
        if (dice) {
          const count = dice[1] ? parseInt(dice[1], 10) : 1;
          const sides = parseInt(dice[2], 10);
          const rolls = Array.from({ length: count }, () => 1 + Math.floor(next() * sides));
          total += sign * rolls.reduce((a, b) => a + b, 0);
          parts.push(`[${rolls.join(", ")}]`);
        } else if (/^\d+$/.test(body)) {
          total += sign * parseInt(body, 10);
          parts.push(body);
        } else {
          throw new Error(`Invalid dice formula: ${formula}`);
        }
      }
      return { total, output: `${formula}: ${parts.join(" ")} = ${total}` };
    },
  };
}

/** Returns the given totals in order, for tests that need an exact row. */
export function scriptedRoller(totals: number[]): Roller {
  let i = 0;
  return {
    roll(formula: string): RollOutcome {
      if (i >= totals.length) throw new Error(`scriptedRoller ran out of totals at ${formula}`);
      const total = totals[i++];
      return { total, output: `${formula}: ${total}` };
    },
  };
}
