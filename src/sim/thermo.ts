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
 * Level 1 chemistry: consecutive reactions A -> B -> C.
 * B is the product; above roughly 70 degC the follow-up reaction B -> C takes off
 * (much higher activation energy) and destroys product. Too cold: A -> B is slow.
 */
export const CHEM = {
  CA0: 1000, // mol/m3 (1 mol/L) feed concentration of A
  Tfeed: toK(20),
  Tref: toK(60),
  k1ref: 0.01, // 1/s at 60 degC (half-life ~69 s)
  Ea1: 60e3, // J/mol
  dH1: -60e3, // J/mol (exothermic, adiabatic rise ~14 K at 1 M)
  k2ref: 2.4e-5, // 1/s at 60 degC for B -> C
  Ea2: 200e3, // J/mol: x7 faster at 80 degC than at 70 degC
  dH2: -20e3, // J/mol
};
