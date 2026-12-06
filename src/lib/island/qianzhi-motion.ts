import type { IslandMotionOverrides } from './config';

/**
 * Qianzhi's island motion profile (batch 2, C版混合， user-approved 2026-12-06).
 *
 * Entry springs (appear/expand/pressExpand/appearExpand/resize) keep the
 * motion table's iOS-fitted values — they carry the fitted overshoot the
 * island is known by. The exit family moves to the C版 values, each verified
 * against the fidelity sim's overshoot budgets (see spring-overshoot.test.ts):
 * collapse 0.43/0.96, swap 0.43/0.90, dismiss 0.36/1.0, alertCollapse
 * 0.48/0.91. Body and corner legs take the same response/damping and keep
 * their fitted delays, so the legs stay in step.
 *
 * Retarget blending keeps the longer local blend: a longer blend preserves
 * more of the current velocity when a user interrupts a transition with
 * another gesture (the up-swipe collapse hand-off depends on it).
 */
const blend = () => ({ blendDuration: 0.12 });
const exit = (response: number, dampingFraction: number) => ({ response, dampingFraction, blendDuration: 0.12 });

const collapse = exit(0.43, 0.96);
// Swap damping raised 0.90 → 0.93 by the fidelity sim: at 0.90 the drawn
// settle overshoot measured 0.65% against the 0.5% budget; 0.93 measures 0.15%.
const swap = exit(0.43, 0.93);
const dismiss = exit(0.36, 1);
const alertCollapse = exit(0.48, 0.91);

const shapeTable = {
  appear: blend(),
  expand: blend(),
  pressExpand: blend(),
  appearExpand: blend(),
  swap,
  collapse,
  alertCollapse,
  collapseSplit: collapse,
  split: blend(),
  unsplit: blend(),
  dismiss,
  resize: blend(),
};

export const qianzhiIslandMotion = {
  shape: shapeTable,
  body: shapeTable,
  corner: shapeTable,
  retarget: {
    collapse: { response: 0.43, dampingFraction: 0.96 },
    alertCollapse: { response: 0.48, dampingFraction: 0.91 },
  },
  press: {
    // C版 press swell: a quick, small grow (scaleX 1.015 / scaleY 1.025 via
    // metrics) that reads within ~70 ms, then a hold past 300 ms expands.
    swell: { response: 0.16, dampingFraction: 0.9 },
    swellTime: 0.3,
  },
  longPress: 0.3,
  longPressBubble: 0.3,
  reduced: {
    duration: 0.12,
    durations: {
      appear: 0.1,
      expand: 0.14,
      pressExpand: 0.14,
      appearExpand: 0.14,
      swap: 0.12,
      collapse: 0.12,
      alertCollapse: 0.12,
      collapseSplit: 0.12,
      split: 0.12,
      unsplit: 0.12,
      dismiss: 0.1,
      resize: 0.1,
    },
  },
} satisfies IslandMotionOverrides;
