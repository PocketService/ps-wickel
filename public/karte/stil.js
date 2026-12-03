// Kartenstil „Papier warm“ (gewählt 03.12.2026 aus drei Varianten).
// Grundlage: Protomaps-Basiskarte (@protomaps/basemaps, Flavor „light“), Farben auf den PS-Stil gezogen.
// Keine POI-Symbole: Orange (#ff4a1c) gehört nur den Wickeltischen.

const STRASSE = '#ffffff';
const KONTUR = '#ddd2c0';
const BESCHRIFTUNG = '#5a5248';
const HOF = '#f6f1e7';

const strassen = {
  other: STRASSE, minor_service: STRASSE, minor_a: STRASSE, minor_b: STRASSE, link: STRASSE, major: STRASSE, highway: STRASSE,
  bridges_other: STRASSE, bridges_minor: STRASSE, bridges_link: STRASSE, bridges_major: STRASSE, bridges_highway: STRASSE,
  minor_service_casing: KONTUR, minor_casing: KONTUR, link_casing: KONTUR, major_casing_late: KONTUR,
  major_casing_early: KONTUR, highway_casing_late: KONTUR, highway_casing_early: KONTUR,
  bridges_other_casing: KONTUR, bridges_minor_casing: KONTUR, bridges_link_casing: KONTUR,
  bridges_major_casing: KONTUR, bridges_highway_casing: KONTUR,
};

const beschriftung = {
  roads_label_minor: BESCHRIFTUNG, roads_label_major: BESCHRIFTUNG,
  roads_label_minor_halo: HOF, roads_label_major_halo: HOF,
  subplace_label: BESCHRIFTUNG, subplace_label_halo: HOF,
  city_label: '#0a0a0a', city_label_halo: HOF,
  state_label: BESCHRIFTUNG, state_label_halo: HOF,
  country_label: BESCHRIFTUNG, address_label: BESCHRIFTUNG, address_label_halo: HOF,
};

export const FLAECHEN = {
  background: '#f6f1e7', earth: '#f6f1e7', water: '#cfe0e6',
  park_a: '#dfe8cf', park_b: '#dfe8cf', wood_a: '#d6e2c4', wood_b: '#d6e2c4', scrub_a: '#e4ead6', scrub_b: '#e4ead6',
  zoo: '#dfe8cf', pedestrian: '#f1ebdf', buildings: '#ebe2d4',
  industrial: '#efe8dc', hospital: '#f3e4dd', school: '#efe6d6',
  railway: '#c2b8a8', boundaries: '#c2b8a8',
};

/** Flavor für basemaps.layers(); `basis` ist namedFlavor('light') aus @protomaps/basemaps. */
export function papierWarm(basis) {
  const flavor = { ...basis, ...FLAECHEN, ...strassen, ...beschriftung };
  delete flavor.pois;
  return flavor;
}
