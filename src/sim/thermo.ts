/** Physical constants and property data (SI units throughout). */
export const R = 8.314462618; // J/(mol K)
export const T0 = 273.15; // K at 0 degC

export const toK = (c: number) => c + T0;
export const toC = (k: number) => k - T0;

/** Dilute aqueous solvent, treated as water. */
export const WATER = {
  rho: 1000, // kg/m3
  cp: 4184, // J/(kg K)
  Tb: toK(100), // K, normal boiling point
  dHvap: 2.257e6, // J/kg
};

/** Arrhenius rate constant referenced to Tref: k = kref exp(-Ea/R (1/T - 1/Tref)). */
export function arrhenius(kref: number, Ea: number, Tref: number, T: number): number {
  return kref * Math.exp((-Ea / R) * (1 / T - 1 / Tref));
}

/**
 * Level 1 chemistry: A -> B (desired), A -> C (side product).
 * The side reaction has the higher activation energy, so hotter = faster
 * but less selective. Classic speed vs. purity trade-off.
 */
export const CHEM = {
  CA0: 1000, // mol/m3 (1 mol/L) feed concentration of A
  Tfeed: toK(20),
  Tref: toK(60),
  k1ref: 0.01, // 1/s at 60 degC (half-life ~69 s)
  Ea1: 60e3, // J/mol
  dH1: -60e3, // J/mol (exothermic, adiabatic rise ~14 K at 1 M)
  k2ref: 3e-4, // 1/s at 60 degC
  Ea2: 120e3, // J/mol
  dH2: -40e3, // J/mol
};
