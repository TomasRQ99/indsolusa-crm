// Pure rules for the customer's registration data (used by the form in the browser and by the server):
// countries with their phone code, how a phone and a tax ID are stored, and the full postal address.
// Nothing here touches the database.

import { addressFormat } from "@/lib/address-formats";
import { findCountry, tidyCountryName } from "@/lib/country-search";

export type Country = { code: string; es: string; en: string; dial: string };

/** Colombia and the United States first (where we sell from and to); then alphabetical in Spanish. */
export const COUNTRIES: Country[] = [
  { code: "CO", es: "Colombia", en: "Colombia", dial: "+57" },
  { code: "US", es: "Estados Unidos", en: "United States", dial: "+1" },
  { code: "AF", es: "Afganistán", en: "Afghanistan", dial: "+93" },
  { code: "AL", es: "Albania", en: "Albania", dial: "+355" },
  { code: "DE", es: "Alemania", en: "Germany", dial: "+49" },
  { code: "AD", es: "Andorra", en: "Andorra", dial: "+376" },
  { code: "AO", es: "Angola", en: "Angola", dial: "+244" },
  { code: "AI", es: "Anguila", en: "Anguilla", dial: "+1" },
  { code: "AG", es: "Antigua y Barbuda", en: "Antigua & Barbuda", dial: "+1" },
  { code: "SA", es: "Arabia Saudí", en: "Saudi Arabia", dial: "+966" },
  { code: "DZ", es: "Argelia", en: "Algeria", dial: "+213" },
  { code: "AR", es: "Argentina", en: "Argentina", dial: "+54" },
  { code: "AM", es: "Armenia", en: "Armenia", dial: "+374" },
  { code: "AW", es: "Aruba", en: "Aruba", dial: "+297" },
  { code: "AU", es: "Australia", en: "Australia", dial: "+61" },
  { code: "AT", es: "Austria", en: "Austria", dial: "+43" },
  { code: "AZ", es: "Azerbaiyán", en: "Azerbaijan", dial: "+994" },
  { code: "BS", es: "Bahamas", en: "Bahamas", dial: "+1" },
  { code: "BD", es: "Bangladés", en: "Bangladesh", dial: "+880" },
  { code: "BB", es: "Barbados", en: "Barbados", dial: "+1" },
  { code: "BH", es: "Baréin", en: "Bahrain", dial: "+973" },
  { code: "BE", es: "Bélgica", en: "Belgium", dial: "+32" },
  { code: "BZ", es: "Belice", en: "Belize", dial: "+501" },
  { code: "BJ", es: "Benín", en: "Benin", dial: "+229" },
  { code: "BM", es: "Bermudas", en: "Bermuda", dial: "+1" },
  { code: "BY", es: "Bielorrusia", en: "Belarus", dial: "+375" },
  { code: "BO", es: "Bolivia", en: "Bolivia", dial: "+591" },
  { code: "BA", es: "Bosnia y Herzegovina", en: "Bosnia and Herzegovina", dial: "+387" },
  { code: "BW", es: "Botsuana", en: "Botswana", dial: "+267" },
  { code: "BR", es: "Brasil", en: "Brazil", dial: "+55" },
  { code: "BN", es: "Brunéi", en: "Brunei", dial: "+673" },
  { code: "BG", es: "Bulgaria", en: "Bulgaria", dial: "+359" },
  { code: "BF", es: "Burkina Faso", en: "Burkina Faso", dial: "+226" },
  { code: "BI", es: "Burundi", en: "Burundi", dial: "+257" },
  { code: "BT", es: "Bután", en: "Bhutan", dial: "+975" },
  { code: "CV", es: "Cabo Verde", en: "Cape Verde", dial: "+238" },
  { code: "KH", es: "Camboya", en: "Cambodia", dial: "+855" },
  { code: "CM", es: "Camerún", en: "Cameroon", dial: "+237" },
  { code: "CA", es: "Canadá", en: "Canada", dial: "+1" },
  { code: "QA", es: "Catar", en: "Qatar", dial: "+974" },
  { code: "TD", es: "Chad", en: "Chad", dial: "+235" },
  { code: "CZ", es: "Chequia", en: "Czechia", dial: "+420" },
  { code: "CL", es: "Chile", en: "Chile", dial: "+56" },
  { code: "CN", es: "China", en: "China", dial: "+86" },
  { code: "CY", es: "Chipre", en: "Cyprus", dial: "+357" },
  { code: "VA", es: "Ciudad del Vaticano", en: "Vatican City", dial: "+39" },
  { code: "KM", es: "Comoras", en: "Comoros", dial: "+269" },
  { code: "CG", es: "Congo", en: "Congo", dial: "+242" },
  { code: "KP", es: "Corea del Norte", en: "North Korea", dial: "+850" },
  { code: "KR", es: "Corea del Sur", en: "South Korea", dial: "+82" },
  { code: "CI", es: "Costa de Marfil", en: "Ivory Coast", dial: "+225" },
  { code: "CR", es: "Costa Rica", en: "Costa Rica", dial: "+506" },
  { code: "HR", es: "Croacia", en: "Croatia", dial: "+385" },
  { code: "CU", es: "Cuba", en: "Cuba", dial: "+53" },
  { code: "CW", es: "Curazao", en: "Curaçao", dial: "+599" },
  { code: "DK", es: "Dinamarca", en: "Denmark", dial: "+45" },
  { code: "DM", es: "Dominica", en: "Dominica", dial: "+1" },
  { code: "EC", es: "Ecuador", en: "Ecuador", dial: "+593" },
  { code: "EG", es: "Egipto", en: "Egypt", dial: "+20" },
  { code: "SV", es: "El Salvador", en: "El Salvador", dial: "+503" },
  { code: "AE", es: "Emiratos Árabes Unidos", en: "United Arab Emirates", dial: "+971" },
  { code: "ER", es: "Eritrea", en: "Eritrea", dial: "+291" },
  { code: "SK", es: "Eslovaquia", en: "Slovakia", dial: "+421" },
  { code: "SI", es: "Eslovenia", en: "Slovenia", dial: "+386" },
  { code: "ES", es: "España", en: "Spain", dial: "+34" },
  { code: "EE", es: "Estonia", en: "Estonia", dial: "+372" },
  { code: "SZ", es: "Esuatini", en: "Eswatini", dial: "+268" },
  { code: "ET", es: "Etiopía", en: "Ethiopia", dial: "+251" },
  { code: "PH", es: "Filipinas", en: "Philippines", dial: "+63" },
  { code: "FI", es: "Finlandia", en: "Finland", dial: "+358" },
  { code: "FJ", es: "Fiyi", en: "Fiji", dial: "+679" },
  { code: "FR", es: "Francia", en: "France", dial: "+33" },
  { code: "GA", es: "Gabón", en: "Gabon", dial: "+241" },
  { code: "GM", es: "Gambia", en: "Gambia", dial: "+220" },
  { code: "GE", es: "Georgia", en: "Georgia", dial: "+995" },
  { code: "GH", es: "Ghana", en: "Ghana", dial: "+233" },
  { code: "GI", es: "Gibraltar", en: "Gibraltar", dial: "+350" },
  { code: "GD", es: "Granada", en: "Grenada", dial: "+1" },
  { code: "GR", es: "Grecia", en: "Greece", dial: "+30" },
  { code: "GL", es: "Groenlandia", en: "Greenland", dial: "+299" },
  { code: "GP", es: "Guadalupe", en: "Guadeloupe", dial: "+590" },
  { code: "GU", es: "Guam", en: "Guam", dial: "+1" },
  { code: "GT", es: "Guatemala", en: "Guatemala", dial: "+502" },
  { code: "GF", es: "Guayana Francesa", en: "French Guiana", dial: "+594" },
  { code: "GN", es: "Guinea", en: "Guinea", dial: "+224" },
  { code: "GQ", es: "Guinea Ecuatorial", en: "Equatorial Guinea", dial: "+240" },
  { code: "GW", es: "Guinea-Bisáu", en: "Guinea-Bissau", dial: "+245" },
  { code: "GY", es: "Guyana", en: "Guyana", dial: "+592" },
  { code: "HT", es: "Haití", en: "Haiti", dial: "+509" },
  { code: "HN", es: "Honduras", en: "Honduras", dial: "+504" },
  { code: "HK", es: "Hong Kong", en: "Hong Kong", dial: "+852" },
  { code: "HU", es: "Hungría", en: "Hungary", dial: "+36" },
  { code: "IN", es: "India", en: "India", dial: "+91" },
  { code: "ID", es: "Indonesia", en: "Indonesia", dial: "+62" },
  { code: "IQ", es: "Irak", en: "Iraq", dial: "+964" },
  { code: "IR", es: "Irán", en: "Iran", dial: "+98" },
  { code: "IE", es: "Irlanda", en: "Ireland", dial: "+353" },
  { code: "IS", es: "Islandia", en: "Iceland", dial: "+354" },
  { code: "KY", es: "Islas Caimán", en: "Cayman Islands", dial: "+1" },
  { code: "CK", es: "Islas Cook", en: "Cook Islands", dial: "+682" },
  { code: "FO", es: "Islas Feroe", en: "Faroe Islands", dial: "+298" },
  { code: "FK", es: "Islas Malvinas", en: "Falkland Islands", dial: "+500" },
  { code: "MH", es: "Islas Marshall", en: "Marshall Islands", dial: "+692" },
  { code: "SB", es: "Islas Salomón", en: "Solomon Islands", dial: "+677" },
  { code: "TC", es: "Islas Turcas y Caicos", en: "Turks & Caicos Islands", dial: "+1" },
  { code: "VG", es: "Islas Vírgenes Británicas", en: "British Virgin Islands", dial: "+1" },
  { code: "VI", es: "Islas Vírgenes de EE. UU.", en: "U.S. Virgin Islands", dial: "+1" },
  { code: "IL", es: "Israel", en: "Israel", dial: "+972" },
  { code: "IT", es: "Italia", en: "Italy", dial: "+39" },
  { code: "JM", es: "Jamaica", en: "Jamaica", dial: "+1" },
  { code: "JP", es: "Japón", en: "Japan", dial: "+81" },
  { code: "JO", es: "Jordania", en: "Jordan", dial: "+962" },
  { code: "KZ", es: "Kazajistán", en: "Kazakhstan", dial: "+7" },
  { code: "KE", es: "Kenia", en: "Kenya", dial: "+254" },
  { code: "KG", es: "Kirguistán", en: "Kyrgyzstan", dial: "+996" },
  { code: "KI", es: "Kiribati", en: "Kiribati", dial: "+686" },
  { code: "XK", es: "Kosovo", en: "Kosovo", dial: "+383" },
  { code: "KW", es: "Kuwait", en: "Kuwait", dial: "+965" },
  { code: "LA", es: "Laos", en: "Laos", dial: "+856" },
  { code: "LS", es: "Lesoto", en: "Lesotho", dial: "+266" },
  { code: "LV", es: "Letonia", en: "Latvia", dial: "+371" },
  { code: "LB", es: "Líbano", en: "Lebanon", dial: "+961" },
  { code: "LR", es: "Liberia", en: "Liberia", dial: "+231" },
  { code: "LY", es: "Libia", en: "Libya", dial: "+218" },
  { code: "LI", es: "Liechtenstein", en: "Liechtenstein", dial: "+423" },
  { code: "LT", es: "Lituania", en: "Lithuania", dial: "+370" },
  { code: "LU", es: "Luxemburgo", en: "Luxembourg", dial: "+352" },
  { code: "MO", es: "Macao", en: "Macao", dial: "+853" },
  { code: "MK", es: "Macedonia del Norte", en: "North Macedonia", dial: "+389" },
  { code: "MG", es: "Madagascar", en: "Madagascar", dial: "+261" },
  { code: "MY", es: "Malasia", en: "Malaysia", dial: "+60" },
  { code: "MW", es: "Malaui", en: "Malawi", dial: "+265" },
  { code: "MV", es: "Maldivas", en: "Maldives", dial: "+960" },
  { code: "ML", es: "Mali", en: "Mali", dial: "+223" },
  { code: "MT", es: "Malta", en: "Malta", dial: "+356" },
  { code: "MA", es: "Marruecos", en: "Morocco", dial: "+212" },
  { code: "MQ", es: "Martinica", en: "Martinique", dial: "+596" },
  { code: "MU", es: "Mauricio", en: "Mauritius", dial: "+230" },
  { code: "MR", es: "Mauritania", en: "Mauritania", dial: "+222" },
  { code: "MX", es: "México", en: "Mexico", dial: "+52" },
  { code: "FM", es: "Micronesia", en: "Micronesia", dial: "+691" },
  { code: "MD", es: "Moldavia", en: "Moldova", dial: "+373" },
  { code: "MC", es: "Mónaco", en: "Monaco", dial: "+377" },
  { code: "MN", es: "Mongolia", en: "Mongolia", dial: "+976" },
  { code: "ME", es: "Montenegro", en: "Montenegro", dial: "+382" },
  { code: "MS", es: "Montserrat", en: "Montserrat", dial: "+1" },
  { code: "MZ", es: "Mozambique", en: "Mozambique", dial: "+258" },
  { code: "MM", es: "Myanmar", en: "Myanmar", dial: "+95" },
  { code: "NA", es: "Namibia", en: "Namibia", dial: "+264" },
  { code: "NR", es: "Nauru", en: "Nauru", dial: "+674" },
  { code: "NP", es: "Nepal", en: "Nepal", dial: "+977" },
  { code: "NI", es: "Nicaragua", en: "Nicaragua", dial: "+505" },
  { code: "NE", es: "Níger", en: "Niger", dial: "+227" },
  { code: "NG", es: "Nigeria", en: "Nigeria", dial: "+234" },
  { code: "NO", es: "Noruega", en: "Norway", dial: "+47" },
  { code: "NC", es: "Nueva Caledonia", en: "New Caledonia", dial: "+687" },
  { code: "NZ", es: "Nueva Zelanda", en: "New Zealand", dial: "+64" },
  { code: "OM", es: "Omán", en: "Oman", dial: "+968" },
  { code: "NL", es: "Países Bajos", en: "Netherlands", dial: "+31" },
  { code: "PK", es: "Pakistán", en: "Pakistan", dial: "+92" },
  { code: "PW", es: "Palaos", en: "Palau", dial: "+680" },
  { code: "PS", es: "Palestina", en: "Palestine", dial: "+970" },
  { code: "PA", es: "Panamá", en: "Panama", dial: "+507" },
  { code: "PG", es: "Papúa Nueva Guinea", en: "Papua New Guinea", dial: "+675" },
  { code: "PY", es: "Paraguay", en: "Paraguay", dial: "+595" },
  { code: "PE", es: "Perú", en: "Peru", dial: "+51" },
  { code: "PF", es: "Polinesia Francesa", en: "French Polynesia", dial: "+689" },
  { code: "PL", es: "Polonia", en: "Poland", dial: "+48" },
  { code: "PT", es: "Portugal", en: "Portugal", dial: "+351" },
  { code: "PR", es: "Puerto Rico", en: "Puerto Rico", dial: "+1" },
  { code: "GB", es: "Reino Unido", en: "United Kingdom", dial: "+44" },
  { code: "CF", es: "República Centroafricana", en: "Central African Republic", dial: "+236" },
  { code: "CD", es: "República Democrática del Congo", en: "DR Congo", dial: "+243" },
  { code: "DO", es: "República Dominicana", en: "Dominican Republic", dial: "+1" },
  { code: "RE", es: "Reunión", en: "Réunion", dial: "+262" },
  { code: "RW", es: "Ruanda", en: "Rwanda", dial: "+250" },
  { code: "RO", es: "Rumanía", en: "Romania", dial: "+40" },
  { code: "RU", es: "Rusia", en: "Russia", dial: "+7" },
  { code: "WS", es: "Samoa", en: "Samoa", dial: "+685" },
  { code: "AS", es: "Samoa Americana", en: "American Samoa", dial: "+1" },
  { code: "KN", es: "San Cristóbal y Nieves", en: "St. Kitts & Nevis", dial: "+1" },
  { code: "SM", es: "San Marino", en: "San Marino", dial: "+378" },
  { code: "VC", es: "San Vicente y las Granadinas", en: "St. Vincent & Grenadines", dial: "+1" },
  { code: "LC", es: "Santa Lucía", en: "St. Lucia", dial: "+1" },
  { code: "ST", es: "Santo Tomé y Príncipe", en: "São Tomé & Príncipe", dial: "+239" },
  { code: "SN", es: "Senegal", en: "Senegal", dial: "+221" },
  { code: "RS", es: "Serbia", en: "Serbia", dial: "+381" },
  { code: "SC", es: "Seychelles", en: "Seychelles", dial: "+248" },
  { code: "SL", es: "Sierra Leona", en: "Sierra Leone", dial: "+232" },
  { code: "SG", es: "Singapur", en: "Singapore", dial: "+65" },
  { code: "SX", es: "Sint Maarten", en: "Sint Maarten", dial: "+1" },
  { code: "SY", es: "Siria", en: "Syria", dial: "+963" },
  { code: "SO", es: "Somalia", en: "Somalia", dial: "+252" },
  { code: "LK", es: "Sri Lanka", en: "Sri Lanka", dial: "+94" },
  { code: "ZA", es: "Sudáfrica", en: "South Africa", dial: "+27" },
  { code: "SD", es: "Sudán", en: "Sudan", dial: "+249" },
  { code: "SS", es: "Sudán del Sur", en: "South Sudan", dial: "+211" },
  { code: "SE", es: "Suecia", en: "Sweden", dial: "+46" },
  { code: "CH", es: "Suiza", en: "Switzerland", dial: "+41" },
  { code: "SR", es: "Surinam", en: "Suriname", dial: "+597" },
  { code: "TH", es: "Tailandia", en: "Thailand", dial: "+66" },
  { code: "TW", es: "Taiwán", en: "Taiwan", dial: "+886" },
  { code: "TZ", es: "Tanzania", en: "Tanzania", dial: "+255" },
  { code: "TJ", es: "Tayikistán", en: "Tajikistan", dial: "+992" },
  { code: "TL", es: "Timor-Leste", en: "Timor-Leste", dial: "+670" },
  { code: "TG", es: "Togo", en: "Togo", dial: "+228" },
  { code: "TO", es: "Tonga", en: "Tonga", dial: "+676" },
  { code: "TT", es: "Trinidad y Tobago", en: "Trinidad & Tobago", dial: "+1" },
  { code: "TN", es: "Túnez", en: "Tunisia", dial: "+216" },
  { code: "TM", es: "Turkmenistán", en: "Turkmenistan", dial: "+993" },
  { code: "TR", es: "Turquía", en: "Turkey", dial: "+90" },
  { code: "TV", es: "Tuvalu", en: "Tuvalu", dial: "+688" },
  { code: "UA", es: "Ucrania", en: "Ukraine", dial: "+380" },
  { code: "UG", es: "Uganda", en: "Uganda", dial: "+256" },
  { code: "UY", es: "Uruguay", en: "Uruguay", dial: "+598" },
  { code: "UZ", es: "Uzbekistán", en: "Uzbekistan", dial: "+998" },
  { code: "VU", es: "Vanuatu", en: "Vanuatu", dial: "+678" },
  { code: "VE", es: "Venezuela", en: "Venezuela", dial: "+58" },
  { code: "VN", es: "Vietnam", en: "Vietnam", dial: "+84" },
  { code: "YE", es: "Yemen", en: "Yemen", dial: "+967" },
  { code: "DJ", es: "Yibuti", en: "Djibouti", dial: "+253" },
  { code: "ZM", es: "Zambia", en: "Zambia", dial: "+260" },
  { code: "ZW", es: "Zimbabue", en: "Zimbabwe", dial: "+263" },
  // Territories with their own code, added 2026-12-17. They go last so that a phone code they share (+44, +61, +590…)
  // still points to the country it belongs to.
  { code: "AX", es: "Åland", en: "Åland Islands", dial: "+358" },
  { code: "BL", es: "San Bartolomé", en: "St. Barthélemy", dial: "+590" },
  { code: "BQ", es: "Caribe Neerlandés (Bonaire, San Eustaquio y Saba)", en: "Caribbean Netherlands (Bonaire, St. Eustatius and Saba)", dial: "+599" },
  { code: "CX", es: "Isla de Navidad", en: "Christmas Island", dial: "+61" },
  { code: "CC", es: "Islas Cocos", en: "Cocos (Keeling) Islands", dial: "+61" },
  { code: "GG", es: "Guernsey", en: "Guernsey", dial: "+44" },
  { code: "IM", es: "Isla de Man", en: "Isle of Man", dial: "+44" },
  { code: "IO", es: "Territorio Británico del Océano Índico", en: "British Indian Ocean Territory", dial: "+246" },
  { code: "JE", es: "Jersey", en: "Jersey", dial: "+44" },
  { code: "MF", es: "San Martín (parte francesa)", en: "St. Martin (French part)", dial: "+590" },
  { code: "MP", es: "Islas Marianas del Norte", en: "Northern Mariana Islands", dial: "+1" },
  { code: "YT", es: "Mayotte", en: "Mayotte", dial: "+262" },
  { code: "NF", es: "Isla Norfolk", en: "Norfolk Island", dial: "+672" },
  { code: "NU", es: "Niue", en: "Niue", dial: "+683" },
  { code: "PN", es: "Islas Pitcairn", en: "Pitcairn Islands", dial: "+64" },
  { code: "EH", es: "Sáhara Occidental", en: "Western Sahara", dial: "+212" },
  { code: "PM", es: "San Pedro y Miquelón", en: "St. Pierre and Miquelon", dial: "+508" },
  { code: "SH", es: "Santa Elena", en: "St. Helena", dial: "+290" },
  { code: "SJ", es: "Svalbard y Jan Mayen", en: "Svalbard and Jan Mayen", dial: "+47" },
  { code: "TK", es: "Tokelau", en: "Tokelau", dial: "+690" },
  { code: "WF", es: "Wallis y Futuna", en: "Wallis and Futuna", dial: "+681" },
];

export const countryOf = (code?: string | null) => COUNTRIES.find((c) => c.code === code) ?? null;
export const countryName = (code: string | null | undefined, es: boolean) => {
  const c = countryOf(code);
  // A country that a person added is stored by its name: it is shown as written.
  return c ? (es ? c.es : c.en) : tidyCountryName(code);
};
/** The code of a known country, written as its code or by any of its names ("GB", "Reino Unido", "England", "UK"); else null. */
export const cleanCountry = (v: unknown) => findCountry(COUNTRIES, v)?.code ?? null;
/** What the server stores from a country box: the code, or the name of a country that a person added to the list. */
export const cleanCountryOrAdded = (v: unknown) => cleanCountry(v) ?? tidyCountryName(v);

/** The different phone codes, shortest list for the picker: "+57", "+1", … */
export const DIAL_CODES = [...new Set(COUNTRIES.map((c) => c.dial))].sort((a, b) => dialRank(a) - dialRank(b) || a.localeCompare(b));
/** "+57" and "+1" lead the picker; the rest go in number order. */
function dialRank(d: string) {
  return d === "+57" ? 0 : d === "+1" ? 1 : 2;
}
export const cleanDial = (v: unknown) => {
  const s = String(v ?? "").trim();
  return DIAL_CODES.includes(s) ? s : "";
};

/**
 * A phone is stored in one piece, country code first: "+57 6016010213".
 * If the person already typed a "+", their number is kept as written.
 * An extension typed after the number ("ext. 24045", "extensión 12", "x 12", "#12") is kept, always written
 * " ext. 24045" (found 2026-12-11: "540 307 4050 ext. 24045" was being stored as "540 307 4050 . 24045").
 */
export function joinPhone(dial: unknown, number: unknown): string | null {
  const raw = String(number ?? "").trim();
  const m = raw.match(/^(.*?\d)[\s,;.]*(?:ext(?:ensi[oó]n)?\.?|x|#)\s*:?\s*(\d{1,8})$/i);
  const ext = m ? ` ext. ${m[2]}` : "";
  const n = (m ? m[1] : raw).replace(/[^\d+()\-.\s]/g, "").replace(/\s+/g, " ").trim().slice(0, 40 - ext.length);
  if (!n.replace(/\D/g, "")) return null;
  if (n.startsWith("+")) return n + ext;
  const d = cleanDial(dial);
  return (d ? `${d} ${n}` : n) + ext;
}

/** The number to dial from a stored phone, digits only: the extension is left out (it is asked for after the call
 *  connects, and a link that carried it would call another number). "+1 540 307 4050 ext. 24045" → "15403074050". */
export const phoneDigits = (phone?: string | null) => String(phone ?? "").replace(/\s*ext\.?\s*\d+\s*$/i, "").replace(/\D/g, "");
/** The link that calls a stored phone. */
export const telHref = (phone: string) => `tel:${phone.trim().startsWith("+") ? "+" : ""}${phoneDigits(phone)}`;

/** The country whose phone code starts this stored phone, if any (Colombia and the United States win a tie). */
export function phoneCountry(phone?: string | null) {
  const p = (phone ?? "").trim();
  if (!p.startsWith("+")) return null;
  // Where several countries share a code, the largest one wins (Russia over Kazakhstan, Italy over the Vatican).
  const main = (c: Country) => Number(c.code === "RU" || c.code === "IT");
  return [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length || main(b) - main(a)).find((c) => p.startsWith(c.dial)) ?? null;
}

/** DIAN check digit ("dígito de verificación") for a Colombian NIT. */
export function nitCheckDigit(nit: string) {
  const w = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  const d = nit.replace(/\D/g, "").split("").reverse();
  const sum = d.reduce((acc, n, i) => acc + Number(n) * (w[i] ?? 0), 0);
  const r = sum % 11;
  return r > 1 ? 11 - r : r;
}

/** "900123456-7" → number and check digit apart. A number without a dash has no check digit. */
export function splitTaxId(raw?: string | null): { base: string; dv: string } {
  const s = String(raw ?? "").trim();
  const m = s.match(/^(.*\d)\s*-\s*(\d)$/);
  return m ? { base: m[1].trim(), dv: m[2] } : { base: s, dv: "" };
}

/** The tax ID as it is stored: the number, and "-digit" when the check digit was given (it is optional). */
export function composeTaxId(raw: unknown, dv: unknown): string | null {
  const typed = splitTaxId(String(raw ?? "").slice(0, 40));
  const digit = String(dv ?? "").replace(/\D/g, "").slice(0, 1) || typed.dv;
  if (!typed.base) return null;
  return digit ? `${typed.base}-${digit}` : typed.base;
}

/** True when a check digit was given and it is not the one DIAN's rule gives for that number. */
export function dvMismatch(base: string, dv: string) {
  const digits = base.replace(/\D/g, "");
  return /^\d$/.test(dv) && digits.length >= 6 && digits.length <= 15 && nitCheckDigit(digits) !== Number(dv);
}

/** A website as people type it ("WWW. EMPRESA.COM") stored as a link that works ("https://www.empresa.com"). Never refuses. */
export function tidyWebsite(v: unknown): string | null {
  const s = String(v ?? "").replace(/\s+/g, "").slice(0, 200);
  if (!s) return null;
  const m = s.match(/^(https?):\/*(.*)$/i);
  const rest = (m ? m[2] : s).replace(/^\/+/, "");
  if (!rest) return null;
  const slash = rest.indexOf("/");
  const host = (slash < 0 ? rest : rest.slice(0, slash)).toLowerCase();
  return `${m ? m[1].toLowerCase() : "https"}://${host}${slash < 0 ? "" : rest.slice(slash)}`;
}

export const looksLikeEmail = (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v.trim());

export type Place = { address?: string | null; city?: string | null; region?: string | null; postalCode?: string | null; country?: string | null };

export type ShipFields = { shipSame?: boolean | null; shipAddress?: string | null; shipCity?: string | null; shipRegion?: string | null; shipPostalCode?: string | null; shipCountry?: string | null };

/** The customer's address fields are the billing address. This is where the goods go: the customer's own
 *  shipping address, or the billing one when it is the same (or when no shipping address was written). */
export function shipPlace(a: Place & ShipFields): Place {
  if (a.shipSame !== false || !(a.shipAddress?.trim() || a.shipCity?.trim())) return a;
  return { address: a.shipAddress, city: a.shipCity, region: a.shipRegion, postalCode: a.shipPostalCode, country: a.shipCountry };
}

/** What an address needs to bill or ship: country, state, city and street. The postal code is asked but not needed. */
export const PLACE_NEEDED = ["country", "region", "city", "address"] as const;
/** The state only counts as missing in the countries whose addresses carry one (see address-formats). */
export const placeMissing = (p: Place) => PLACE_NEEDED.filter((k) => !p[k]?.trim() && (k !== "region" || addressFormat(p.country).regionNeeded));

/** Second line of a postal address: "Bogotá, Cundinamarca 110111, Colombia". Empty when nothing is known. */
export function placeLine(p: Place, es: boolean) {
  const region = p.region && p.region !== p.city ? p.region : null;
  const first = [p.city, [region, p.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [first, countryName(p.country, es)].filter(Boolean).join(", ");
}

/** Street plus city, department, postal code and country, for documents and deliveries. On a document (one item
 *  per line) the country goes on its own line, as on the company's own quotes (owner, 2026-11-27): "U.S.A.". */
export function fullAddress(p: Place, es: boolean, sep = "\n") {
  if (sep !== "\n") return [p.address?.trim(), placeLine(p, es)].filter(Boolean).join(sep);
  const country = p.country === "US" && !es ? "U.S.A." : countryName(p.country, es);
  return [p.address?.trim(), placeLine({ ...p, country: null }, es), country].filter(Boolean).join("\n");
}
