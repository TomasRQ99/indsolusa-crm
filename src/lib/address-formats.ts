// How an address is written in each country: what the state is called there (departamento, estado, provincia,
// emirato…), the list to choose it from where we have it, whether an address needs it at all, and what the
// postal code is called (ZIP, CEP, P.O. Box…). The address boxes rearrange themselves with the country chosen.
// Nothing here touches the database.

type Kind = "departamento" | "estado" | "provincia" | "region" | "emirato" | "prefectura" | "condado" | "canton" | "any";

/** [label in Spanish, label in English, "the …" in Spanish, "the …" in English] */
const KIND: Record<Kind, [string, string, string, string]> = {
  departamento: ["Departamento", "Department", "el departamento", "the department"],
  estado: ["Estado", "State", "el estado", "the state"],
  provincia: ["Provincia", "Province", "la provincia", "the province"],
  region: ["Región", "Region", "la región", "the region"],
  emirato: ["Emirato", "Emirate", "el emirato", "the emirate"],
  prefectura: ["Prefectura", "Prefecture", "la prefectura", "the prefecture"],
  condado: ["Condado", "County", "el condado", "the county"],
  canton: ["Cantón", "Canton", "el cantón", "the canton"],
  any: ["Estado / Provincia / Región", "State / Province / Region", "el estado, provincia o región", "the state, province or region"],
};

/** Each entry is the name as it is stored, then other ways people write it ("Florida|FL"). */
const REGIONS: Record<string, string[]> = {
  CO: ["Amazonas", "Antioquia", "Arauca", "Atlántico", "Bogotá D.C.|Bogotá|Bogota DC|Distrito Capital|Bogotá Distrito Capital", "Bolívar", "Boyacá", "Caldas", "Caquetá", "Casanare", "Cauca", "Cesar", "Chocó", "Córdoba", "Cundinamarca", "Guainía", "Guaviare", "Huila", "La Guajira|Guajira", "Magdalena", "Meta", "Nariño", "Norte de Santander", "Putumayo", "Quindío", "Risaralda", "San Andrés y Providencia|San Andrés|Archipiélago de San Andrés, Providencia y Santa Catalina", "Santander", "Sucre", "Tolima", "Valle del Cauca|Valle", "Vaupés", "Vichada"],
  US: ["Alabama|AL", "Alaska|AK", "Arizona|AZ", "Arkansas|AR", "California|CA", "Colorado|CO", "Connecticut|CT", "Delaware|DE", "District of Columbia|DC|Washington DC", "Florida|FL", "Georgia|GA", "Hawaii|HI", "Idaho|ID", "Illinois|IL", "Indiana|IN", "Iowa|IA", "Kansas|KS", "Kentucky|KY", "Louisiana|LA", "Maine|ME", "Maryland|MD", "Massachusetts|MA", "Michigan|MI", "Minnesota|MN", "Mississippi|MS", "Missouri|MO", "Montana|MT", "Nebraska|NE", "Nevada|NV", "New Hampshire|NH", "New Jersey|NJ", "New Mexico|NM", "New York|NY", "North Carolina|NC", "North Dakota|ND", "Ohio|OH", "Oklahoma|OK", "Oregon|OR", "Pennsylvania|PA", "Rhode Island|RI", "South Carolina|SC", "South Dakota|SD", "Tennessee|TN", "Texas|TX", "Utah|UT", "Vermont|VT", "Virginia|VA", "Washington|WA", "West Virginia|WV", "Wisconsin|WI", "Wyoming|WY"],
  MX: ["Aguascalientes", "Baja California", "Baja California Sur", "Campeche", "Chiapas", "Chihuahua", "Ciudad de México|CDMX|Distrito Federal|Mexico City", "Coahuila", "Colima", "Durango", "Estado de México|México|Edomex", "Guanajuato", "Guerrero", "Hidalgo", "Jalisco", "Michoacán", "Morelos", "Nayarit", "Nuevo León", "Oaxaca", "Puebla", "Querétaro", "Quintana Roo", "San Luis Potosí", "Sinaloa", "Sonora", "Tabasco", "Tamaulipas", "Tlaxcala", "Veracruz", "Yucatán", "Zacatecas"],
  CA: ["Alberta|AB", "British Columbia|BC", "Manitoba|MB", "New Brunswick|NB", "Newfoundland and Labrador|NL|Newfoundland", "Northwest Territories|NT", "Nova Scotia|NS", "Nunavut|NU", "Ontario|ON", "Prince Edward Island|PE|PEI", "Quebec|QC|Québec", "Saskatchewan|SK", "Yukon|YT"],
  AE: ["Abu Dhabi|Abu Dabi", "Ajman", "Dubai|Dubái", "Fujairah", "Ras Al Khaimah", "Sharjah", "Umm Al Quwain"],
  BR: ["Acre|AC", "Alagoas|AL", "Amapá|AP", "Amazonas|AM", "Bahia|BA", "Ceará|CE", "Distrito Federal|DF", "Espírito Santo|ES", "Goiás|GO", "Maranhão|MA", "Mato Grosso|MT", "Mato Grosso do Sul|MS", "Minas Gerais|MG", "Pará|PA", "Paraíba|PB", "Paraná|PR", "Pernambuco|PE", "Piauí|PI", "Rio de Janeiro|RJ", "Rio Grande do Norte|RN", "Rio Grande do Sul|RS", "Rondônia|RO", "Roraima|RR", "Santa Catarina|SC", "São Paulo|SP", "Sergipe|SE", "Tocantins|TO"],
  AR: ["Buenos Aires", "Ciudad Autónoma de Buenos Aires|CABA|Capital Federal", "Catamarca", "Chaco", "Chubut", "Córdoba", "Corrientes", "Entre Ríos", "Formosa", "Jujuy", "La Pampa", "La Rioja", "Mendoza", "Misiones", "Neuquén", "Río Negro", "Salta", "San Juan", "San Luis", "Santa Cruz", "Santa Fe", "Santiago del Estero", "Tierra del Fuego", "Tucumán"],
  CL: ["Arica y Parinacota", "Tarapacá", "Antofagasta", "Atacama", "Coquimbo", "Valparaíso", "Metropolitana de Santiago|Región Metropolitana|RM|Santiago", "O'Higgins", "Maule", "Ñuble", "Biobío|Bío-Bío", "La Araucanía|Araucanía", "Los Ríos", "Los Lagos", "Aysén", "Magallanes"],
  PE: ["Amazonas", "Áncash", "Apurímac", "Arequipa", "Ayacucho", "Cajamarca", "Callao", "Cusco|Cuzco", "Huancavelica", "Huánuco", "Ica", "Junín", "La Libertad", "Lambayeque", "Lima", "Loreto", "Madre de Dios", "Moquegua", "Pasco", "Piura", "Puno", "San Martín", "Tacna", "Tumbes", "Ucayali"],
  EC: ["Azuay", "Bolívar", "Cañar", "Carchi", "Chimborazo", "Cotopaxi", "El Oro", "Esmeraldas", "Galápagos", "Guayas", "Imbabura", "Loja", "Los Ríos", "Manabí", "Morona Santiago", "Napo", "Orellana", "Pastaza", "Pichincha", "Santa Elena", "Santo Domingo de los Tsáchilas|Santo Domingo", "Sucumbíos", "Tungurahua", "Zamora Chinchipe"],
  AU: ["Australian Capital Territory|ACT", "New South Wales|NSW", "Northern Territory|NT", "Queensland|QLD", "South Australia|SA", "Tasmania|TAS", "Victoria|VIC", "Western Australia|WA"],
};

/** Countries where an address always carries the state, and what it is called there. Elsewhere it is asked but not needed. */
const NEEDED: Record<string, Kind> = {
  CO: "departamento", GT: "departamento", HN: "departamento", SV: "departamento", NI: "departamento", UY: "departamento", PY: "departamento", BO: "departamento", PE: "departamento",
  US: "estado", MX: "estado", BR: "estado", VE: "estado", AU: "estado", IN: "estado",
  CA: "provincia", AR: "provincia", EC: "provincia", CR: "provincia", DO: "provincia", PA: "provincia", ES: "provincia", IT: "provincia", CN: "provincia",
  CL: "region", AE: "emirato", JP: "prefectura",
};
/** Called by its own name, but an address is complete without it. */
const OPTIONAL: Record<string, Kind> = { GB: "condado", IE: "condado", CH: "canton", CU: "provincia", KR: "provincia", ZA: "provincia", PH: "provincia", TR: "provincia", NL: "provincia", BE: "provincia", DE: "estado", AT: "estado", MY: "estado", NG: "estado", HT: "departamento", FR: "region", NZ: "region" };

/** [Spanish, English, example] where the postal code has its own name. */
const POSTAL: Record<string, [string, string, string]> = {
  US: ["Código ZIP", "ZIP code", "33166"], PR: ["Código ZIP", "ZIP code", "00918"],
  CO: ["Código postal", "Postal code", "110111"], MX: ["Código postal (C.P.)", "Postal code (C.P.)", "06600"],
  CA: ["Código postal", "Postal code", "K1A 0B1"], BR: ["CEP", "CEP", "01310-100"],
  GB: ["Código postal (postcode)", "Postcode", "SW1A 1AA"], IE: ["Eircode", "Eircode", "D02 X285"],
  IN: ["Código PIN", "PIN code", "400001"], ES: ["Código postal", "Postal code", "28001"],
  AR: ["Código postal", "Postal code", "C1425"], CL: ["Código postal", "Postal code", "7500000"],
  AE: ["Apartado postal (P.O. Box)", "P.O. Box", "P.O. Box 12345"], QA: ["Apartado postal (P.O. Box)", "P.O. Box", "P.O. Box 12345"],
};
/** Countries that do not use postal codes. */
const NO_POSTAL = new Set(["AE", "QA", "PA", "HK", "AW", "CW", "BS", "BZ", "BO"]);

/** How the street line looks there. */
const STREET: Record<string, string> = {
  CO: "Calle 100 # 8A-55, oficina 301", US: "8300 NW 53rd St, Suite 350", CA: "100 King St W, Suite 5600",
  MX: "Av. Insurgentes Sur 1602, Col. Crédito Constructor", AE: "Unit 9, Al Moosa Tower 1, Sheikh Zayed Rd",
  BR: "Av. Paulista 1000, sala 51", AR: "Av. Corrientes 1234, piso 5", CL: "Av. Providencia 1208, of. 301",
  PE: "Av. Javier Prado Este 492, of. 1201", EC: "Av. Amazonas N34-120 y Atahualpa", ES: "Calle de Alcalá 45, 3.º B",
};

export type AddressFormat = {
  /** What the state is called: ["Departamento", "Department"]. */
  region: [string, string];
  /** With its article, for sentences: ["el departamento", "the department"]. */
  regionThe: [string, string];
  /** True when an address there is not complete without it. */
  regionNeeded: boolean;
  /** The list to choose from (name as stored first), when we have it. */
  regions: string[] | null;
  postal: [string, string];
  postalExample: string;
  /** True when the country has no postal codes. */
  noPostal: boolean;
  street: string | null;
};

export function addressFormat(country?: string | null): AddressFormat {
  const c = (country ?? "").toUpperCase();
  const kind = NEEDED[c] ?? OPTIONAL[c] ?? "any";
  const k = KIND[kind];
  const p = POSTAL[c];
  return {
    region: [k[0], k[1]],
    regionThe: [k[2], k[3]],
    regionNeeded: c in NEEDED,
    regions: REGIONS[c]?.map((r) => r.split("|")[0]) ?? null,
    postal: p ? [p[0], p[1]] : ["Código postal", "Postal code"],
    postalExample: p?.[2] ?? "",
    noPostal: NO_POSTAL.has(c),
    street: STREET[c] ?? null,
  };
}

const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** The name on the country's list for what a person or a document wrote ("FL", "florida", "BOGOTA D.C."), or null. */
export function matchRegion(country: string | null | undefined, written: string | null | undefined): string | null {
  const list = REGIONS[(country ?? "").toUpperCase()];
  const w = plain(written ?? "");
  if (!list || !w) return null;
  const hit = list.find((r) => r.split("|").some((x) => plain(x) === w));
  return hit ? hit.split("|")[0] : null;
}
