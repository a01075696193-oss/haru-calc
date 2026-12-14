// Court dimensions in metres (FIBA). Rim centre is the origin on the floor plane; the court runs toward +z.
export const COURT = {
  rimY: 3.05, rimR: 0.2286, boardZ: -0.375, baseZ: -1.575, halfZ: 12.425,
  sideX: 7.5, threeR: 6.75, cornerX: 6.6, paintW: 4.9, ftZ: 4.225,
};
// Floor plane covers x in [-12,12], z in [-6,18]
export const FLOOR = { x0: -12, z0: -6, size: 24 };
