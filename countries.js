/* Countries with Google Trends "Trending now" data. Names come from the browser (Intl.DisplayNames). */
window.RADAR_COUNTRIES = ('AE SA EG KW QA BH OM JO LB IQ MA DZ TN LY SD YE PS SY ' +
  'US GB CA AU NZ IE IN PK BD LK NP ' +
  'DE FR IT ES PT NL BE AT CH SE NO DK FI IS PL CZ SK HU RO BG GR HR SI RS BA MK AL UA BY MD EE LV LT LU MT CY GE AZ AM KZ UZ TR IL RU ' +
  'JP KR CN TW HK SG MY ID TH VN PH KH MM MN ' +
  'BR MX AR CL CO PE VE EC UY PY BO CR PA GT SV HN NI DO PR ' +
  'ZA NG KE GH ET TZ UG ZW ZM CM CI SN AO MZ').split(' ');
// Arabic-speaking countries open in Arabic by default.
window.RADAR_AR = new Set('AE SA EG KW QA BH OM JO LB IQ MA DZ TN LY SD YE PS SY'.split(' '));
